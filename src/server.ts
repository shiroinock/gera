import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { basename, extname, join, resolve, sep } from "node:path";
import { type Edits, check, resolve as resolveCopy, withEdits } from "./copy.ts";
import { Conflict, draws, type Project, type RendererConfig, type Usecase } from "./project.ts";
import { Camera, type Frame, type Target } from "./shoot.ts";

/** 画面が読む、プロジェクトの様子 */
export interface ProjectView {
  name: string;
  scenes: Project["config"]["scenes"];
  usecases: Usecase[];
  /** `scenes` は、描けるシーンの名前 */
  headless: { name: string; scenes: string[] }[];
  live: { name: string; scenes: string[]; src: string; sandboxed: boolean }[];
  copy: Awaited<ReturnType<Project["read"]>>["copy"];
  version: string;
  problems: string[];
}

/** `/api/render` の1行。`image` は画像の URL */
export type FrameView = Omit<Frame, "file"> & { image?: string };

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};
/** 画像を取っておく枚数(見比べている分が消えないだけの数) */
const KEEP = 300;

class Bad extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function body(req: IncomingMessage): Promise<unknown> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > 5_000_000) throw new Bad(413, "大きすぎる");
    parts.push(c as Buffer);
  }
  return JSON.parse(Buffer.concat(parts).toString("utf8"));
}

/** 手元だけで動くサーバーを立てる。`web` は、組み立てた画面のフォルダ */
export async function serve(project: Project, web: string, port: number, log: (l: string) => void) {
  const camera = new Camera(project, log);
  const shots = await mkdtemp(join(tmpdir(), "gera-"));
  const kept: string[] = [];
  const live = project.config.renderers.filter((r) => r.type === "live");
  // 最初の1枚を待たせないよう、先に立てておく(立てられなければ、撮るときに伝わる)
  for (const r of camera.headless.values()) r.start().catch(() => {});

  const file = async (res: ServerResponse, root: string, path: string) => {
    const f = resolve(root, `.${sep}${path}`);
    if (!f.startsWith(resolve(root) + sep)) throw new Bad(404, "無い");
    const data = await readFile(f).catch(() => {
      throw new Bad(404, "無い");
    });
    res.writeHead(200, { "content-type": TYPES[extname(f)] ?? "application/octet-stream", "cache-control": "no-store" }).end(data);
  };
  const json = (res: ServerResponse, status: number, v: unknown) =>
    res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(v));

  async function view(): Promise<ProjectView> {
    const { copy, version } = await project.read();
    const { name, scenes, usecases = [], renderers } = project.config;
    const can = (r: RendererConfig) => scenes.filter((s) => draws(r, s.name)).map((s) => s.name);
    return {
      name,
      scenes,
      usecases,
      headless: renderers.filter((r) => r.type === "headless").map((r) => ({ name: r.name, scenes: can(r) })),
      live: live.map((r) => ({ name: r.name, scenes: can(r), src: r.url ?? `/live/${r.name}/index.html`, sandboxed: !r.url })),
      copy,
      version,
      problems: check(copy),
    };
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    // ほかのサイトから、名前の付け替え(DNS rebinding)で読まれたり、書き換えを頼まれたりしないように
    const { port: at } = server.address() as AddressInfo;
    const hosts = [`127.0.0.1:${at}`, `localhost:${at}`];
    if (!hosts.includes(req.headers.host ?? "")) throw new Bad(403, "このホスト名では開けない");
    const url = new URL(req.url ?? "/", "http://gera");
    const path = decodeURIComponent(url.pathname);
    if (req.method === "GET") {
      if (path === "/api/project") return json(res, 200, await view());
      if (path.startsWith("/shots/")) return file(res, shots, path.slice(7));
      const l = live.find((r) => r.files && path.startsWith(`/live/${r.name}/`));
      if (l) return file(res, resolve(project.dir, l.files!), path.slice(`/live/${l.name}/`.length));
      return file(res, web, path === "/" ? "index.html" : path.slice(1));
    }
    if (req.method !== "POST") throw new Bad(405, "使えない");
    if (!hosts.some((h) => req.headers.origin === `http://${h}`)) throw new Bad(403, "gera の画面からだけ頼める");
    if (path === "/api/save") {
      const { edits, version } = (await body(req)) as { edits: Edits; version: string };
      const next = withEdits((await project.read()).copy, edits);
      // 前からあった食い違いでは止めず、描けなくなるものだけを断る
      try {
        resolveCopy(next);
      } catch (e) {
        throw new Bad(400, (e as Error).message);
      }
      await project.save(next, version);
      return json(res, 200, await view());
    }
    if (path === "/api/render") {
      // 文は画面が持っているものを使う(開いているあいだにファイルが変わっても、並んでいる画面どうしが食い違わないように)
      const { copy, targets, keep = [] } = (await body(req)) as { copy: Record<string, string>; targets: Target[]; keep?: string[] };
      if (!copy || !Array.isArray(targets) || !Array.isArray(keep)) throw new Bad(400, "頼みの形が違う");
      res.writeHead(200, { "content-type": "application/x-ndjson", "cache-control": "no-store" });
      let gone = false;
      res.on("close", () => (gone = true));
      for await (const { file: f, ...frame } of camera.shoot(copy, targets, shots, () => gone)) {
        if (f) kept.push(f);
        res.write(`${JSON.stringify({ ...frame, image: f && `/shots/${basename(f)}` } satisfies FrameView)}\n`);
      }
      res.end();
      // 画面がまだ使うもの(打ち替える前の絵など)は消さない
      const used = new Set(keep.map((u) => join(shots, basename(u))));
      const old = kept.slice(0, Math.max(0, kept.length - KEEP)).filter((f) => !used.has(f));
      kept.splice(0, kept.length, ...kept.filter((f) => !old.includes(f)));
      for (const f of old) await rm(f, { force: true });
      return;
    }
    throw new Bad(404, "無い");
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((e: Error) => {
      const status = e instanceof Bad ? e.status : e instanceof Conflict ? 409 : 500;
      if (status === 500) log(String(e.stack ?? e));
      if (res.headersSent) res.end(`${JSON.stringify({ error: e.message })}\n`);
      else json(res, status, { error: e.message });
    });
  });
  await new Promise<void>((ok, no) => server.once("error", no).listen(port, "127.0.0.1", ok));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
    async stop() {
      camera.stop();
      server.closeAllConnections();
      server.close();
      await rm(shots, { recursive: true, force: true });
    },
  };
}
