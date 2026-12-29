// 校正の画面を、ヘッドレスの Chrome で本当に動かして確かめ、速さを測る(人の画面には何も出ない)。
//   node scripts/e2e.ts [画像の置き場]      Chrome の場所は CHROME で変えられる
// 見るのは、garenne の例(React の見本。macOS なら本物の部品も)と、作り物の 120 場面(examples/mock)
import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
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

type Page = Awaited<ReturnType<typeof connect>>;

/** 画面を開いて、全部撮り終わるまで待つ */
async function open(dev: string, project: string): Promise<Page> {
  const url = await start(process.execPath, ["src/cli.ts", "serve", project, "--port", "0"], /校正の画面:(\S+)/);
  const made = (await (await fetch(`http://${new URL(dev).host}/json/new?about:blank`, { method: "PUT" })).json()) as { webSocketDebuggerUrl: string };
  const p = await connect(made.webSocketDebuggerUrl);
  await p.send("Page.enable");
  await p.send("Page.navigate", { url });
  await p.until(`${status}.includes('変わった')`, `${project} のはじめの画面`);
  console.log(`\n${project}:`, await p.run(status));
  return p;
}

const status = "(document.querySelector('.status')?.textContent ?? '')";
const view = "document.querySelector('.field').dataset.view.split(',').map(Number)";
const count = "(document.querySelector('.group output')?.textContent ?? '')";
const near = "[...document.querySelectorAll('.paper[data-frame] img')]";
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

/** よく使う動き */
function hands(p: Page) {
  const key = async (key: string, modifiers = 0) => {
    const text = key.length === 1 && !modifiers ? key : undefined;
    await p.send("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", key, text, modifiers });
    await p.send("Input.dispatchKeyEvent", { type: "keyUp", key, modifiers });
    // 寄る動きが終わるまで
    await wait(450);
  };
  const click = async (x: number, y: number) => {
    for (const type of ["mousePressed", "mouseReleased"]) await p.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    await wait(450);
  };
  const type = (selector: string, text: string) =>
    p.run(`{ const t = document.querySelector(${JSON.stringify(selector)});
      Object.getOwnPropertyDescriptor(t.constructor.prototype, 'value').set.call(t, ${JSON.stringify(text)});
      t.dispatchEvent(new Event('input', { bubbles: true })); }`);
  /** 一覧から選ぶ(キーで絞ってから) */
  const pick = async (search: string) => {
    await type("input[type=search]", search);
    await p.run("{ const b = document.querySelector('nav .pick'); if (b.getAttribute('aria-expanded') !== 'true') b.click(); }");
    await p.until("document.querySelector('textarea')", "書く欄");
    await wait(450);
  };
  /** 成り立たなければ、失敗で終わる */
  const must = async (what: string, code: string) => {
    if (!(await p.run(`!!(${code})`))) throw new Error(`成り立たない:${what}`);
    console.log("確かめた:", what);
  };
  /** 選んでいる場所の、窓の中の点 */
  const spot = async () => (await p.run(`(() => { const f = document.querySelector('.field'), r = f.getBoundingClientRect(), [x, y] = f.dataset.at.split(',').map(Number); return [r.x + x, r.y + y]; })()`)) as [number, number];
  return { key, click, type, pick, must, spot };
}
const CTRL = 2;
const SHIFT = 8;

async function garenne(dev: string) {
  const p = await open(dev, process.env.GERA_PROJECT ?? "examples/garenne");
  const { key, click, type, pick, must, spot } = hands(p);
  await p.shot("1-all");
  await must("ユースケースの題と説明が並ぶ", "document.querySelectorAll('.lane h2').length >= 6 && document.querySelectorAll('.lane p').length >= 6");

  // 文 → 画面
  await pick("ticket.pickHelp");
  await must("もう見えているなら、動かさない", `${near}.length === 0 && ${count} === '1 / 1'`);
  await key("g", CTRL);
  await must("開いた状態の場面へ寄り、場所の数が出る", `${count} === '1 / 1' && ${near}.some(i => i.alt.includes('「選ぶ」の説明'))`);
  await p.shot("2-help");
  // どの文が出ないかは、撮れるレンダラーで変わる(macOS では SwiftUI の部品も撮れる)
  await type("input[type=search]", "");
  await p.run("document.querySelectorAll('.find input[type=checkbox]')[1].click()");
  await wait(200);
  await must("出ていない文だけに絞れる", "document.querySelector('nav .pick') && [...document.querySelectorAll('nav li:not(.on) .pick .meta')].every(m => /どの場面にも出ていない|写っていない/.test(m.textContent))");
  await p.run("document.querySelector('nav li:not(.on) .pick').click()");
  await wait(450);
  await must("出ていない文は、そう出る", "/どの場面にも出ていない|写っていない/.test(document.querySelector('main > .none').textContent)");
  await p.run("document.querySelectorAll('.find input[type=checkbox]')[1].click()");

  // 場所を送る。書く欄の中でも効く
  await key("Escape");
  await key("1");
  await pick("notice.question");
  const total = Number(((await p.run(count)) as string).split(" / ")[1]);
  await key("g", CTRL);
  await must("Ctrl+G で次へ", `${count} === '2 / ${total}'`);
  await key("g", CTRL | SHIFT);
  await key("g", CTRL | SHIFT);
  await must("前へ送ると、端から回る", `${count} === '${total} / ${total}'`);
  await key("Escape");
  await key("n");
  await must("書く欄の外では n で次へ", `${count} === '1 / ${total}'`);
  await must("寄ると、場面が1枚まるごと入る", `(() => { const r = document.querySelector('.field').getBoundingClientRect(); return [...document.querySelectorAll('.paper')].some(e => { const q = e.getBoundingClientRect(); return q.width > 500 && q.left >= r.left && q.right <= r.right && q.top >= r.top && q.bottom <= r.bottom; }); })()`);

  // 画面 → 文
  const at = await spot();
  await key("Escape");
  await must("Escape で選ぶのをやめる", "!document.querySelector('nav .on')");
  await click(...at);
  await must("画面の中の文を押すと、その文が選ばれる", "document.querySelector('nav .on code:last-of-type') && [...document.querySelectorAll('nav .on code')].some(c => c.textContent === 'notice.question')");

  // 打ち替え
  await type("input[type=search]", "");
  await pick("desk");
  await p.run(`window.__was = ${near}[0].src; window.__at = performance.now(); window.__took = 0;
    (function look() { const i = ${near}[0]; if (i && i.src !== window.__was) window.__took = performance.now() - window.__at; else requestAnimationFrame(look); })()`);
  await type("textarea", "ご案内と受付の係");
  await p.until("window.__took", "見えている場面の打ち替え");
  await p.until(`${status}.includes('変わった')`, "全部の場面の打ち替え");
  console.log(`窓口→ご案内と受付の係:見えている場面が ${(await p.run("window.__took")).toFixed(0)} ms。${await p.run(status)}`);
  await must("打ち替えた文が、絵の中にある", `${near}.some(i => decodeURIComponent(i.src).includes('ご案内と受付の係') || i.src.includes('/shots/'))`);
  await must("切れた文に印が付く", "document.querySelector('nav .on .cut')?.textContent === '切れた'");
  await p.run("document.querySelector('header input[type=checkbox]').click()");
  await wait(700);
  await must("打ち替える前の絵が、並ぶ", `${near}.some(i => i.alt.includes('打ち替える前') && i.complete && i.naturalWidth)`);
  await p.shot("3-compare");
  await p.run("document.querySelector('header input[type=checkbox]').click()");
  await type("input[type=search]", "リード");
  await must("絞り込みから外れても、書く欄が残る", "document.querySelector('textarea')?.value === 'ご案内と受付の係'");

  // ミニマップ
  await type("input[type=search]", "");
  await key("Escape");
  await key("Escape");
  await pick("ticket.pickHelp");
  const map = (await p.run(`(() => { const c = document.querySelector('.minimap canvas'), r = c.getBoundingClientRect(), [x, y] = c.dataset.now.split(',').map(Number); return [r.x + x, r.y + y]; })()`)) as [number, number];
  await p.run("document.querySelector('.field').focus()");
  await key("1");
  await p.shot("4-minimap");
  const far = Number(await p.run(`${view}[2]`));
  await click(...map);
  await must("ミニマップの点を押すと、そこへ寄る", `${view}[2] > ${far * 3} && ${near}.some(i => i.alt.includes('「選ぶ」の説明'))`);
  await must("選んだ文が1か所で、見えていれば、向きのしるしは出ない", "!document.querySelector('.way')");

  // 向きのしるし
  await pick("role.lead");
  await p.run("document.querySelector('.field').focus()");
  await key("1");
  await must("全体を見ていれば、向きのしるしは出ない", "!document.querySelector('.way')");
  await key("2");
  await must("寄ると、外にある所の向きと数が、端に出る", "document.querySelectorAll('.way').length > 0 && [...document.querySelectorAll('.way')].some(b => Number(b.textContent) > 1)");
  await p.shot("4-ways");
  const was = await p.run("document.querySelector('.hud output').textContent");
  await p.run("document.querySelector('.way').click()");
  await wait(600);
  await must("しるしを押すと、その向きのいちばん近い所へ移る", `document.querySelector('.hud output').textContent !== ${JSON.stringify(was)}`);
}

async function mock(dev: string) {
  const p = await open(dev, "examples/mock");
  const { key, pick, must } = hands(p);
  await p.shot("5-many");
  await must("全体を見ているときは、細かい絵を1枚も置かない", `${near}.length === 0`);
  /** 動かしながら、1コマごとの時間を測る */
  const smooth = async (what: string, zoom: boolean) => {
    const got = (await p.run(`(async () => {
      const f = document.querySelector('.field'), r = f.getBoundingClientRect(), ts = [];
      let last = await new Promise(requestAnimationFrame);
      for (let i = 0; i < 90; i++) {
        const d = Math.sin(i / 90 * Math.PI * 2);
        f.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: r.x + 500, clientY: r.y + 400, ctrlKey: ${zoom}, deltaY: ${zoom} ? -d * 8 : d * 30, deltaX: ${zoom} ? 0 : d * 40 }));
        const t = await new Promise(requestAnimationFrame);
        ts.push(t - last); last = t;
      }
      ts.sort((a, b) => a - b);
      return [ts[45], ts[85], ${near}.length];
    })()`)) as number[];
    console.log(`${what}:1コマ 中央 ${got[0]!.toFixed(1)} ms・95% ${got[1]!.toFixed(1)} ms`);
    if (got[1]! > 60) throw new Error(`遅い:${what}`);
  };
  await smooth("全体を見て、動かす", false);
  await smooth("全体を見て、拡大・縮小", true);
  await pick("desk");
  await key("1");
  await smooth("窓口を選んで、全体を動かす", false);
  await key("Escape");
  await key("n");
  await must("寄っても、細かい絵は見えている分だけ", `${near}.length > 0 && ${near}.length < 10`);

  // 仮の描き替え:撮り直しが届く前に、重ねる canvas が変わる
  const got = (await p.run(`(async () => {
    const c = [...document.querySelectorAll('.field > canvas')].at(-1), a = c.toDataURL(), src = ${near}.map(i => i.src).join();
    const t = document.querySelector('textarea'), at = performance.now();
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(t, '受付の人');
    t.dispatchEvent(new Event('input', { bubbles: true }));
    let rough = 0;
    for (;;) {
      await new Promise(requestAnimationFrame);
      const now = performance.now() - at;
      if (!rough && ${near}.map(i => i.src).join() === src && c.toDataURL() !== a) rough = now;
      if (${near}.map(i => i.src).join() !== src) return [rough, now];
      if (now > 10000) return [rough, 0];
    }
  })()`)) as [number, number];
  if (!got[0] || !got[1]) throw new Error("仮の描き替えか、撮り直しが来ない");
  console.log(`打ってから:仮の描き替え ${got[0].toFixed(0)} ms・見えている場面の撮り直し ${got[1].toFixed(0)} ms`);
  await p.shot("6-near");
}

let code = 0;
try {
  const chrome = process.env.CHROME ?? ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/opt/pw-browsers/chromium"].find((f) => existsSync(f)) ?? "chromium";
  const dev = await start(chrome, ["--headless=new", ...(process.getuid?.() === 0 ? ["--no-sandbox"] : []), "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=1500,1000", "--no-first-run", "about:blank"], /DevTools listening on (\S+)/);
  await garenne(dev);
  await mock(dev);
} catch (e) {
  console.error(e);
  code = 1;
} finally {
  for (const c of children) c.kill();
  await wait(500);
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
}
process.exit(code);
