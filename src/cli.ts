#!/usr/bin/env node
import { mkdir, writeFile } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { check } from "./copy.ts";
import { Project } from "./project.ts";
import { report } from "./report.ts";
import { serve } from "./server.ts";
import { Camera, type Frame, idOf } from "./shoot.ts";
import type { Cut } from "./protocol.ts";

const HELP = `gera:UI の文言を、使われている画面を見ながら校正する

使い方:
  gera serve [フォルダ] [--port 番号]             校正の画面を立てる(既定は 4372)
  gera shoot [フォルダ] [--out 置き場] [--strict]  全部のシーンを窓を出さずに撮り、一覧と記録を書く
                                                   (--strict なら、見切れか省略があると失敗で終わる)
  gera bench [フォルダ] [--term 呼び名] [--times 回]  呼び名を打ち替えてから、使われている画面が撮り終わるまでを測る
  gera check [フォルダ]                            文言の JSON の食い違いを調べる

フォルダは gera.json のあるところ(既定は、いまのフォルダ)
`;

const here = dirname(fileURLToPath(import.meta.url));
const log = (l: string) => console.error(l);

async function shoot(project: Project, out: string, strict: boolean) {
  await mkdir(out, { recursive: true });
  const camera = new Camera(project, log);
  const frames: Frame[] = [];
  try {
    for await (const f of camera.shoot(await camera.texts(), camera.targets(), out)) {
      frames.push(f);
      const list = (name: string, cut: Cut) => {
        const keys = f.uses.filter((u) => u.cut === cut).map((u) => u.key);
        return keys.length ? `\t${name}:${keys.join("、")}` : "";
      };
      console.log(`${idOf(f)}\t${f.error ? `撮れない:${f.error}` : basename(f.file!)}${list("見切れ", true)}${list("省略", "ellipsis")}`);
    }
  } finally {
    camera.stop();
  }
  const { copy } = await project.read();
  const named = frames.map((f) => ({ ...f, file: f.file && basename(f.file) }));
  await writeFile(join(out, "report.json"), `${JSON.stringify({ project: project.config.name, frames: named }, null, 2)}\n`);
  await writeFile(join(out, "index.html"), report(project.config, copy, named));
  console.log(`一覧:${join(out, "index.html")}`);
  if (!frames.length || frames.some((f) => f.error) || (strict && frames.some((f) => f.uses.some((u) => u.cut)))) process.exitCode = 1;
}

async function bench(project: Project, term: string | undefined, times: number) {
  const out = resolve("shots", "bench");
  await mkdir(out, { recursive: true });
  const { copy } = await project.read();
  const key = term ?? Object.keys(copy.terms)[0];
  if (!key || !copy.terms[key]) throw new Error(`呼び名「${key}」が無い`);
  const camera = new Camera(project, log);
  try {
    const t0 = performance.now();
    const all: Frame[] = [];
    for await (const f of camera.shoot(await camera.texts(), camera.targets(), out)) all.push(f);
    const failed = all.find((f) => f.error);
    if (failed) throw new Error(failed.error);
    console.log(`レンダラーを立てて、全部(${all.length} 枚)を撮り終わるまで:${Math.round(performance.now() - t0)} ms`);
    const keys = new Set(Object.entries(copy.messages).filter(([, m]) => m.text.includes(`{@${key}}`)).map(([k]) => k));
    const targets = all.filter((f) => f.uses.some((u) => keys.has(u.key)));
    const runs: number[] = [];
    const parts: Record<string, number> = {};
    for (let i = 0; i < times; i++) {
      const at = performance.now();
      for await (const f of camera.shoot(await camera.texts({ terms: { [key]: `打ち替え${i}` } }), targets, out)) {
        for (const [k, v] of Object.entries({ ...f.ms, やり取り: f.took - Object.values(f.ms ?? {}).reduce((a, b) => a + b, 0) })) parts[k] = (parts[k] ?? 0) + v;
      }
      runs.push(performance.now() - at);
    }
    runs.sort((a, b) => a - b);
    const ms = (n: number) => `${Math.round(n)} ms`;
    console.log(`「${copy.terms[key].text}」を打ち替えて、使われている ${targets.length} 枚が撮り終わるまで(${times} 回):中央 ${ms(runs[runs.length >> 1]!)}・最短 ${ms(runs[0]!)}・最長 ${ms(runs.at(-1)!)}`);
    const n = times * targets.length;
    console.log(`1枚の内訳(平均):${Object.entries(parts).map(([k, v]) => `${k} ${(v / n).toFixed(1)} ms`).join("・")}`);
  } finally {
    camera.stop();
  }
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      port: { type: "string", default: "4372" },
      out: { type: "string", default: "shots" },
      strict: { type: "boolean", default: false },
      term: { type: "string" },
      times: { type: "string", default: "20" },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  const [cmd, dir = "."] = positionals;
  if (values.help || !cmd) return void console.log(HELP);
  if (!["serve", "shoot", "bench", "check"].includes(cmd)) throw new Error(`「${cmd}」は無い\n\n${HELP}`);
  const project = await Project.open(dir);
  if (cmd === "shoot") return shoot(project, resolve(values.out), values.strict);
  if (cmd === "bench") return bench(project, values.term, Math.max(1, Number(values.times) || 1));
  if (cmd === "check") {
    const problems = check((await project.read()).copy);
    for (const p of problems) console.log(p);
    if (problems.length) process.exitCode = 1;
    else console.log("食い違いは無い");
    return;
  }
  // 組み立てたあとは dist/gera.js の隣、ソースから動かすときは dist/ の中
  const web = basename(here) === "src" ? join(here, "..", "dist", "web") : join(here, "web");
  const s = await serve(project, web, Number(values.port), log);
  console.log(`校正の画面:${s.url}`);
  for (const sig of ["SIGINT", "SIGTERM"] as const) process.once(sig, () => void s.stop().then(() => process.exit(0)));
}

main().catch((e: Error) => {
  console.error(e.message);
  process.exit(1);
});
