// 試験用のレンダラー。画像の代わりに文をそのまま書き、`{…}` の無い長い文を「切れた」と答える
import { writeFileSync } from "node:fs";
import { createInterface } from "node:readline";

console.log("組み立ての記録が混ざる");
console.log(JSON.stringify({ gera: 1, scenes: ["home", "about"] }));
const KEYS = { home: ["home.title", "home.lead"], about: ["about.title"] };
createInterface({ input: process.stdin }).on("line", (l) => {
  const q = JSON.parse(l);
  if (q.copy["home.title"] === "落ちる") process.exit(3);
  if (q.copy["home.title"] === "断る") return console.log(JSON.stringify({ id: q.id, error: "描けない" }));
  if (q.copy["home.title"] === "形違い") return console.log(JSON.stringify({ id: q.id, width: 1, height: 1 }));
  writeFileSync(q.out, JSON.stringify(q.copy));
  const uses = KEYS[q.scene].map((key, i) => ({ key, boxes: [{ x: 10, y: 10 + i * 20, w: q.copy[key].length * 10, h: 12 }], cut: false }));
  console.log(JSON.stringify({ id: q.id, width: q.width, height: q.height, uses }));
});
