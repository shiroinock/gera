import { type ChildProcess, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import type { Ready, RenderReply, RenderRequest, Shot } from "./protocol.ts";
import { settle } from "./protocol.ts";

/** 立ち上がれなかったレンダラーを、次に立ててみるまで(ミリ秒) */
const RETRY = 3000;

type Rendered = Shot & { ms?: Record<string, number> };

/** ヘッドレスのレンダラー。立てたままにして、続けて頼む(立てるのに時間がかかるので) */
export class Headless {
  private child?: ChildProcess;
  private started?: Promise<Ready>;
  private waiting = new Map<number, { ok: (r: Rendered) => void; no: (e: Error) => void }>();
  private next = 1;
  private readonly command: string[];
  private readonly cwd: string;
  private readonly log: (line: string) => void;

  constructor(command: string[], cwd: string, log: (line: string) => void = () => {}) {
    this.command = command;
    this.cwd = cwd;
    this.log = log;
  }

  /** 立てる。もう立っていれば、それを使う。落ちていれば立て直す */
  start(): Promise<Ready> {
    return (this.started ??= new Promise<Ready>((ok, no) => {
      const [bin, ...args] = this.command;
      const child = spawn(bin!, args, { cwd: this.cwd, stdio: ["pipe", "pipe", "pipe"] });
      this.child = child;
      const tail: string[] = [];
      let ready = false;
      const end = (why: string) => {
        if (this.child !== child) return;
        this.child = undefined;
        // 立ち上がれなかったものは、同じ頼みの残りの画面のために、すぐには立て直さない(組み立てを繰り返さないように)
        if (ready) this.started = undefined;
        else setTimeout(() => (this.started = undefined), RETRY).unref();
        const e = new Error([why, ...tail].join("\n"));
        no(e);
        for (const w of this.waiting.values()) w.no(e);
        this.waiting.clear();
      };
      child.on("error", (e) => end(`レンダラーを立てられない:${e.message}`));
      child.on("close", (code, signal) => end(`レンダラーが終わった(${signal ?? code})`));
      // 終わったあとに書いても、アプリごと落ちないように(終わりは close で知る)
      child.stdin.on("error", () => {});
      createInterface({ input: child.stderr }).on("line", (l) => {
        tail.push(l);
        if (tail.length > 20) tail.shift();
        this.log(l);
      });
      createInterface({ input: child.stdout }).on("line", (l) => {
        let m: unknown;
        try {
          m = JSON.parse(l);
        } catch {
          // 組み立ての記録などが混ざっても止まらない
          return this.log(l);
        }
        if (!ready) {
          const r = m as Ready;
          if (r?.gera !== 1 || !Array.isArray(r.scenes)) return this.log(l);
          ready = true;
          return ok(r);
        }
        const r = m as RenderReply;
        const w = this.waiting.get(r?.id);
        if (!w) return this.log(l);
        this.waiting.delete(r.id);
        if ("error" in r) w.no(new Error(r.error));
        else w.ok(settle(r));
      });
    }));
  }

  async render(req: Omit<RenderRequest, "id">): Promise<Rendered> {
    await this.start();
    const id = this.next++;
    return new Promise((ok, no) => {
      if (!this.child?.stdin) return no(new Error("レンダラーが終わった"));
      this.waiting.set(id, { ok, no });
      this.child.stdin.write(`${JSON.stringify({ id, ...req })}\n`);
    });
  }

  stop() {
    this.child?.stdin?.end();
    this.child?.kill();
  }
}
