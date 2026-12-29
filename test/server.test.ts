import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { Project } from "../src/project.ts";
import { settle } from "../src/protocol.ts";
import { type FrameView, type ProjectView, serve } from "../src/server.ts";
import { Camera, type Frame } from "../src/shoot.ts";

let dir: string;
let s: Awaited<ReturnType<typeof serve>>;

before(async () => {
  dir = await mkdtemp(join(tmpdir(), "gera-test-"));
  await cp(join(import.meta.dirname, "fake"), dir, { recursive: true });
  await writeFile(join(dir, "index.html"), "画面");
  s = await serve(await Project.open(dir), dir, 0, () => {});
});
after(async () => {
  await s.stop();
  await rm(dir, { recursive: true, force: true });
});

const post = (path: string, v: unknown, origin = s.url.slice(0, -1)) =>
  fetch(new URL(path, s.url), { method: "POST", headers: { origin }, body: JSON.stringify(v) });
const texts = { "home.title": "窓口に届いた", "home.lead": "{n} 件", "about.title": "説明" };
const targets = [["home", "広い"], ["home", "狭い"], ["about", "広い"]].map(([scene, size]) => ({ renderer: "fake", scene, size }));
const view = async () => (await (await fetch(new URL("/api/project", s.url))).json()) as ProjectView;

test("打ち替えた文で撮り、場所と切れを返す", async () => {
  const res = await post("/api/render", { copy: { ...texts, "home.title": "受付に届いた" }, targets });
  const frames = (await res.text()).trim().split("\n").map((l) => JSON.parse(l) as FrameView);
  assert.deepEqual(frames.map((f) => `${f.scene}/${f.size}`), ["home/広い", "home/狭い", "about/広い"]);
  const image = await (await fetch(new URL(frames[0]!.image!, s.url))).json();
  assert.equal((image as Record<string, string>)["home.title"], "受付に届いた");
  // 狭い幅では、横にはみ出した文を、切れたと数える
  assert.deepEqual(frames.map((f) => f.uses.filter((u) => u.cut).map((u) => u.key)), [[], ["home.title"], []]);
});

test("レンダラーが断っても落ちても、次は撮れる", async () => {
  const one = async (title: string) => {
    const t = await (await post("/api/render", { copy: { ...texts, "home.title": title }, targets: targets.slice(0, 1) })).text();
    return JSON.parse(t) as FrameView;
  };
  assert.match((await one("断る")).error!, /描けない/);
  assert.match((await one("形違い")).error!, /答えの形が違う/);
  assert.match((await one("落ちる")).error!, /レンダラーが終わった/);
  assert.equal((await one("戻った")).error, undefined);
});

test("保存し、ほかで書き換えられていたら断る", async () => {
  const { version } = await view();
  const edits = { terms: { desk: "受付" } };
  assert.equal((await post("/api/save", { edits: { messages: { "home.title": "{@none}" } }, version })).status, 400);
  const saved = (await (await post("/api/save", { edits, version })).json()) as ProjectView;
  assert.equal(saved.copy.terms.desk!.text, "受付");
  assert.equal(JSON.parse(await readFile(join(dir, "copy.json"), "utf8")).terms.desk.text, "受付");
  assert.equal((await post("/api/save", { edits, version })).status, 409);
  // 同じ版からの保存が重なっても、通るのは1つだけ
  const { version: now } = saved;
  const got = await Promise.all(["甲", "乙", "丙"].map((t) => post("/api/save", { edits: { terms: { desk: t } }, version: now })));
  assert.deepEqual(got.map((r) => r.status).sort(), [200, 409, 409]);
  JSON.parse(await readFile(join(dir, "copy.json"), "utf8"));
});

test("ほかのサイトからの頼みと、フォルダの外を断る", async () => {
  assert.equal((await post("/api/save", {}, "http://evil.example")).status, 403);
  assert.equal((await post("/api/save", {}, "null")).status, 403);
  const status = (path: string, host: string) =>
    new Promise<number>((ok, no) => request({ port: new URL(s.url).port, host: "127.0.0.1", path, headers: { host } }, (r) => ok(r.resume().statusCode!)).on("error", no).end());
  const own = new URL(s.url).host;
  assert.equal(await status("/", own), 200);
  assert.equal(await status("/", "evil.example"), 403);
  assert.equal(await status("/..%2f..%2f..%2fetc%2fpasswd", own), 404);
});

test("コマンドからも、全部のシーンを撮れる", async () => {
  const camera = new Camera(await Project.open(dir));
  const got: Frame[] = [];
  for await (const f of camera.shoot(await camera.texts(), camera.targets(), dir)) got.push(f);
  camera.stop();
  assert.equal(got.length, 3);
  assert.ok(got.every((f) => f.file && !f.error));
});

test("見切れと省略を分け、両方あれば見切れとする", () => {
  const box = (x: number, cut?: boolean | "ellipsis") => ({ x, y: 0, w: 50, h: 10, cut });
  const { uses } = settle({ width: 100, height: 100, uses: [
    { key: "short", boxes: [box(0, "ellipsis")], cut: "ellipsis" },
    { key: "both", boxes: [box(0, "ellipsis"), box(60)], cut: "ellipsis" },
    { key: "gone", boxes: [], cut: "ellipsis" },
  ] });
  assert.deepEqual(uses.map((u) => u.cut), ["ellipsis", true, "ellipsis"]);
});

test("縦に画像の外へ出た文は、見切れと数えない", () => {
  const box = (x: number, y: number) => ({ x, y, w: 50, h: 10 });
  const { uses } = settle({ width: 100, height: 100, uses: [
    { key: "below", boxes: [{ ...box(0, 200), cut: true }, box(0, 0)], cut: true },
    { key: "right", boxes: [box(60, 0)], cut: false },
    { key: "help", boxes: [], cut: false },
  ] });
  assert.deepEqual(uses.map((u) => [u.key, u.boxes.length, u.cut]), [["below", 1, false], ["right", 1, true], ["help", 0, false]]);
});
