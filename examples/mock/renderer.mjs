// 作り物の画像を返す、ヘッドレスの型の見本。本物のアプリの窓を撮る代わりに、窓に見える SVG を書く。
// 場面が多いとき・撮り直しが遅いときに、キャンバスがどう動くかを試すためのもの。
//   GERA_MOCK_MS:1枚にかける時間(ミリ秒。既定は 90。garenne の本物の部品が1枚 70〜90 だったのに合わせた)
import { readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";

const { scenes } = JSON.parse(readFileSync(new URL("gera.json", import.meta.url), "utf8"));
const wait = Number(process.env.GERA_MOCK_MS ?? 90);
const ARGS = { task: "検索の並び順を直す", who: "リード", state: "未着手", count: "3", level: "高", tickets: "「在庫をまとめる」" };
const esc = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const fill = (s) => s.replace(/\{\{|\}\}|\{([^{}]+)\}/g, (m, k) => (k ? (ARGS[k] ?? "…") : m[0]));
/** 字の幅の見積もり。絵のほうを、この幅に合わせて描く */
const wide = (s, size) => [...s].reduce((n, c) => n + (c.charCodeAt(0) < 0x2000 ? 0.56 : 1), 0) * size;

function draw(name, W, H, copy) {
  const uses = new Map();
  const out = [];
  const rect = (x, y, w, h, fill, r = 0) => out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`);
  /** 文を1行で出す。`max` に入らなければ「…」で省く */
  const say = (key, x, y, max, size = 13, color = "#e6e6e6") => {
    const full = fill(copy[key] ?? key);
    let s = full;
    const cut = wide(full, size) > max && "ellipsis";
    if (cut) while (s && wide(`${s}…`, size) > max) s = s.slice(0, -1);
    if (cut) s += "…";
    const w = wide(s, size);
    if (s) out.push(`<text x="${x}" y="${y + size}" font-size="${size}" fill="${color}" textLength="${w}" lengthAdjust="spacingAndGlyphs">${esc(s)}</text>`);
    const u = uses.get(key) ?? { key, boxes: [], cut: false };
    u.boxes.push({ x, y, w, h: size * 1.3, cut, text: full });
    u.cut ||= cut;
    uses.set(key, u);
    return w;
  };
  const keys = Object.keys(copy);
  const n = scenes.findIndex((s) => s.name === name);
  const pick = (i) => keys[(n * 7 + i * 5) % keys.length];
  rect(0, 0, W, H, "#1a1b1d");
  rect(0, 0, W, 38, "#2b2b2d");
  ["#ff5f57", "#febc2e", "#28c840"].forEach((c, i) => out.push(`<circle cx="${20 + i * 20}" cy="19" r="6" fill="${c}"/>`));
  // 左:一覧
  rect(0, 38, 240, H - 38, "#222326");
  for (let i = 0; i < 6; i++) say(pick(i), 20, 60 + i * 44, 200);
  // 真ん中:ペイン(字の代わりの帯)
  const mid = W - 240 - 320;
  say(["role.desk", "role.lead", "role.implement"][n % 3], 260, 50, 200, 14);
  for (let i = 0; i < 14; i++) rect(260, 90 + i * 26, mid * (0.35 + ((n * 13 + i * 29) % 50) / 100), 8, i % 5 ? "#3a3d42" : "#31598a", 4);
  // 右:札の並び
  rect(W - 320, 38, 320, H - 38, "#1e1e1e");
  for (let i = 0; i < 5; i++) {
    const y = 54 + i * 126;
    rect(W - 308, y, 296, 114, "#2a2a2b", 8);
    say(pick(i + 6), W - 296, y + 12, 272, 13, "#a0a0a0");
    say(pick(i + 11), W - 296, y + 40, 272);
    rect(W - 296, y + 74, 130, 26, "#444447", 6);
    say(pick(i + 16), W - 286, y + 79, 110);
  }
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="system-ui, sans-serif">${out.join("")}</svg>`, uses: [...uses.values()] };
}

console.log(JSON.stringify({ gera: 1, scenes: scenes.map((s) => s.name) }));
// 1枚ずつ、頼まれた順に
let last = Promise.resolve();
createInterface({ input: process.stdin }).on("line", (l) => {
  last = last.then(async () => {
    const q = JSON.parse(l);
    const { svg, uses } = draw(q.scene, q.width, q.height, q.copy);
    await new Promise((ok) => setTimeout(ok, wait));
    writeFileSync(q.out, svg);
    console.log(JSON.stringify({ id: q.id, width: q.width, height: q.height, uses, ms: { 待つふり: wait } }));
  });
});
