// 撮り直すまでのあいだ、変わった文の所だけを、撮ってある絵の上に仮に描き替える
import { type Message, parse } from "../src/copy.ts";
import type { Rect } from "./layout.ts";
import { around, type Place } from "./places.ts";

const literal = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** 前の書き方 `was` で `drawn` と出ていた文を、新しい書き方 `now` で書く。差し込んだ値が分からなければ例で埋める */
export function refill(was: string, drawn: string | undefined, now: string, m?: Message): string {
  const values: Record<string, string> = {};
  const parts = parse(was);
  const names = parts.flatMap((p) => ("arg" in p ? [p.arg] : []));
  if (drawn !== undefined && names.length) {
    const got = drawn.match(new RegExp(`^${parts.map((p) => ("text" in p ? literal(p.text) : "(.*?)")).join("")}$`, "s"));
    names.forEach((n, i) => got && (values[n] = got[i + 1]!));
  }
  return parse(now).map((p) => ("text" in p ? p.text : "arg" in p ? (values[p.arg] ?? m?.args?.[p.arg]?.example ?? "…") : "")).join("");
}

interface Ink { back: string; ink: string }
const inks = new WeakMap<HTMLImageElement, Map<string, Ink>>();

/** 絵のその場所の、地の色と字の色(ふちにいちばん多い色と、それからいちばん遠い色) */
function inkOf(img: HTMLImageElement, r: Rect): Ink {
  const at = `${r.x},${r.y},${r.w},${r.h}`;
  let mine = inks.get(img);
  if (!mine) inks.set(img, (mine = new Map()));
  const had = mine.get(at);
  if (had) return had;
  const w = Math.max(2, Math.min(400, Math.round(r.w)));
  const h = Math.max(2, Math.round(r.h));
  const c = document.createElement("canvas");
  [c.width, c.height] = [w, h];
  const g = c.getContext("2d", { willReadFrequently: true })!;
  // 場所は画面の点。絵は、その何倍かの細かさのことがある
  const k = img.naturalWidth / (img.dataset.width ? Number(img.dataset.width) : img.naturalWidth);
  g.drawImage(img, r.x * k, r.y * k, w * k, h * k, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data;
  const rgb = (i: number) => [px[i * 4]!, px[i * 4 + 1]!, px[i * 4 + 2]!] as const;
  const count = new Map<string, number>();
  for (let x = 0; x < w; x++) for (const y of [0, h - 1]) {
    const c = rgb(y * w + x).join();
    count.set(c, (count.get(c) ?? 0) + 1);
  }
  const back = [...count].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
  const [r0, g0, b0] = back.split(",").map(Number) as [number, number, number];
  let far = -1;
  let ink = back;
  for (let i = 0; i < w * h; i++) {
    const [a, b, c] = rgb(i);
    const d = (a - r0) ** 2 + (b - g0) ** 2 + (c - b0) ** 2;
    if (d > far) [far, ink] = [d, `${a},${b},${c}`];
  }
  const got = { back: `rgb(${back})`, ink: `rgb(${ink})` };
  mine.set(at, got);
  return got;
}

/** 仮に描く。`g` は、場面の左上が 0,0 で、画面の点で描けるようにしておく */
export function patch(g: CanvasRenderingContext2D, img: HTMLImageElement, p: Place, was: string, now: string, m?: Message) {
  const area = around(p.boxes);
  const line = p.boxes[0]!.h;
  const { back, ink } = inkOf(img, area);
  const before = p.boxes[0]!.text ?? refill(was, undefined, was, m);
  const text = refill(was, p.boxes[0]!.text, now, m);
  g.font = "100px system-ui, sans-serif";
  // 1行で切れていなければ、前の文の幅から字の大きさが分かる
  const guess = p.boxes.length === 1 && !p.cut && before ? (100 * area.w) / g.measureText(before).width : line * 0.77;
  const size = Math.min(line * 0.95, Math.max(line * 0.6, guess));
  g.font = `${size}px system-ui, sans-serif`;
  const rows: string[] = [];
  if (p.boxes.length === 1) {
    // 前から切れていた所は、そこで行き止まりなので、はみ出させない
    let t = text;
    if (p.cut) while (t && g.measureText(t === text ? t : `${t}…`).width > area.w) t = t.slice(0, -1);
    rows.push(t === text ? t : `${t}…`);
  }
  else {
    let row = "";
    for (const c of text) {
      if (row && g.measureText(row + c).width > area.w) {
        rows.push(row);
        row = "";
      }
      row += c;
    }
    rows.push(row);
  }
  g.textBaseline = "middle";
  rows.forEach((t, i) => {
    g.fillStyle = back;
    g.fillRect(area.x - 1, area.y + i * line, Math.max(area.w, g.measureText(t).width) + 2, line);
  });
  if (rows.length < p.boxes.length) g.fillRect(area.x - 1, area.y, area.w + 2, area.h);
  g.fillStyle = ink;
  rows.forEach((t, i) => g.fillText(t, area.x, area.y + (i + 0.5) * line));
}
