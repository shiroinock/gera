// 校正の画面を、ヘッドレスの Chrome で本当に動かして確かめ、速さを測る(人の画面には何も出ない)。
//   node scripts/e2e.ts [画像の置き場]      Chrome の場所は CHROME で変えられる
import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

const out = process.argv[2] ?? "shots/e2e";
mkdirSync(out, { recursive: true });
const profile = mkdtempSync(join(tmpdir(), "gera-chrome-"));
const children: ChildProcess[] = [];

/** 立てて、`pattern` の行が出るまで待つ */
function start(bin: string, args: string[], pattern: RegExp): Promise<string> {
  const c = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
  children.push(c);
  return new Promise((ok, no) => {
    for (const s of [c.stdout!, c.stderr!]) {
      createInterface({ input: s }).on("line", (l) => {
        const m = l.match(pattern);
        if (m) ok(m[1]!);
      });
    }
    c.on("error", no).on("exit", (code) => no(new Error(`${bin} が終わった(${code})`)));
  });
}

async function connect(ws: string) {
  const sock = new WebSocket(ws);
  await new Promise((ok, no) => {
    sock.onopen = ok;
    sock.onerror = no;
  });
  let id = 0;
  const waiting = new Map<number, (r: { result?: any; error?: { message: string } }) => void>();
  sock.onmessage = (e) => {
    const m = JSON.parse(String(e.data));
    waiting.get(m.id)?.(m);
  };
  const send = (method: string, params: object = {}): Promise<any> =>
    new Promise((ok, no) => {
      waiting.set(++id, (m) => (m.error ? no(new Error(m.error.message)) : ok(m.result)));
      sock.send(JSON.stringify({ id, method, params }));
    });
  const run = async (code: string) => {
    const r = await send("Runtime.evaluate", { expression: code, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const until = async (code: string, what: string) => {
    for (const end = Date.now() + 20_000; Date.now() < end; ) {
      if (await run(`!!(${code})`)) return;
      await new Promise((ok) => setTimeout(ok, 25));
    }
    throw new Error(`待っても来ない:${what}`);
  };
  const shot = async (name: string) => {
    const { data } = await send("Page.captureScreenshot", { format: "png" });
    writeFileSync(join(out, `${name}.png`), Buffer.from(data, "base64"));
  };
  return { send, run, until, shot };
}

try {
  const url = await start(process.execPath, ["src/cli.ts", "serve", process.env.GERA_PROJECT ?? "examples/garenne", "--port", "0"], /校正の画面:(\S+)/);
  const chrome = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
  const dev = await start(chrome, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=1500,1000", "--no-first-run", "about:blank"], /DevTools listening on (\S+)/);
  const pages = (await (await fetch(`http://${new URL(dev).host}/json`)).json()) as { type: string; webSocketDebuggerUrl: string }[];
  const p = await connect(pages.find((x) => x.type === "page")!.webSocketDebuggerUrl);
  await p.send("Page.enable");
  await p.send("Page.navigate", { url });

  const visible = "[...document.querySelectorAll('figure')].filter(f => f.offsetParent)";
  const status = "(document.querySelector('.status')?.textContent ?? '')";
  await p.until(`${status}.includes('変わった') && !${visible}.some(f => f.querySelector('.wait'))`, "はじめの画面");
  console.log("はじめ:", await p.run(status));
  await p.shot("1-all");

  const rows = "[...document.querySelectorAll('nav .pick')]";
  const pick = async (i: number) => {
    await p.run(`${rows}[${i}].click()`);
    await p.until("document.querySelector('textarea')", "書く欄");
  };
  /** 書く欄に入れて、画面が全部変わるまでを待つ。動いている画面(iframe)は、答えが届くまでの時間を測る */
  const type = async (text: string) => {
    await p.run(`window.__busy = false; window.__obs?.disconnect(); window.__obs = new MutationObserver(() => { if (document.querySelector('.status').textContent.includes('撮り直して')) window.__busy = true; }); window.__obs.observe(document.querySelector('.status'), { childList: true, characterData: true, subtree: true }); window.__live = 0; window.__n = 0; window.__at = performance.now();
      window.__hear ??= addEventListener('message', e => { if (e.data?.type === 'gera:shown') { window.__live = performance.now() - window.__at; window.__n++; } }) ?? true;
      window.__was = [...document.querySelectorAll('.paper:not(.old) > img')].filter(i => i.offsetParent).map(i => i.src);
      var t = document.querySelector('textarea');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(t, ${JSON.stringify(text)});
      t.dispatchEvent(new Event('input', { bubbles: true }));`);
    await p.until(`[...document.querySelectorAll('.paper:not(.old) > img')].filter(i => i.offsetParent).every(i => !window.__was.includes(i.src)) && window.__busy && ${status}.includes('変わった')`, "打ち替えた画面");
    return (await p.run(`({ status: ${status}, live: window.__live, n: window.__n, figures: ${visible}.length })`)) as { status: string; live: number; n: number; figures: number };
  };

  const words = ["受付", "まとめ役", "受け持ち", "お便り", "札"];
  for (const [i, w] of words.entries()) {
    await pick(i);
    const was = await p.run("document.querySelector('textarea').value");
    const r = await type(w);
    console.log(`${was}→${w}:${r.figures} 画面が並ぶ。${r.status}。動いている画面は ${r.n} 枚が ${r.live.toFixed(0)} ms`);
    await p.shot(`${i + 2}-${["desk", "lead", "assignee", "notice", "ticket"][i]}`);
  }
  // 続けて打ったときの速さ
  await pick(0);
  const ms: number[] = [];
  for (let i = 0; i < 50; i++) ms.push(Number((await type(`受付${i}`)).status.match(/([\d.]+) 秒/)![1]) * 1000);
  ms.sort((a, b) => a - b);
  console.log(`続けて 50 回:中央 ${ms[25]} ms・最短 ${ms[0]} ms・最長 ${ms[49]} ms`);
  // 長い文で切れるか・前と並べる
  await type("ご案内と受付の係");
  await p.run("document.querySelector('header input[type=checkbox]').click()");
  await p.shot("7-compare");
  console.log("切れた文:", await p.run("document.querySelector('.find label').textContent"));
  /** 成り立たなければ、失敗で終わる */
  const must = async (what: string, code: string) => {
    if (!(await p.run(`!!(${code})`))) throw new Error(`成り立たない:${what}`);
    console.log("確かめた:", what);
  };
  await must("50 回打ち替えても、打ち替える前の絵が残る", `(async () => {
    const src = document.querySelector('.old img').src;
    return (await fetch(src)).ok;
  })()`);
  await must("動いている画面は、書いてある幅のまま並ぶ", `[...document.querySelectorAll('iframe')].filter(f => f.offsetParent).every(f => [300, 420, 760].includes(f.clientWidth))`);
  // 選ぶのをやめると、隠れていた画面の印も戻る
  await pick(4);
  await p.run("document.querySelector('nav .on .pick').click()");
  await p.until(`${visible}.every(f => f.querySelector('.mark'))`, "全部の画面の印");
  await must("隠れていた画面にも、切れた印が戻る", `${visible}.some(f => f.querySelector('iframe[title^="react/tickets"]') && f.querySelector('.mark.bad'))`);
  // 絞り込みから外れる文を打っても、書く欄が残る
  await p.run(`{ const f = document.querySelector('input[type=search]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(f, 'まとめ役'); f.dispatchEvent(new Event('input', { bubbles: true })); }`);
  await pick(0);
  await type("世話人");
  await must("絞り込みから外れても、書く欄が残る", "document.querySelector('textarea')?.value === '世話人'");
} finally {
  for (const c of children) c.kill();
  await new Promise((ok) => setTimeout(ok, 500));
  rmSync(profile, { recursive: true, force: true });
}
process.exit(0);
