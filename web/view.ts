// キャンバスの、いま見ている所の計算
import type { Rect } from "./layout.ts";

/** 左上に見えている点と、拡大の率 */
export interface View { x: number; y: number; s: number }
export interface Room { w: number; h: number }

export const MIN = 0.01;
export const MAX = 4;
const keep = (s: number) => Math.min(MAX, Math.max(MIN, s));

export const seenRect = (v: View, r: Room): Rect => ({ x: v.x, y: v.y, w: r.w / v.s, h: r.h / v.s });
export const meets = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** 画面の点 (px, py) を動かさずに、`by` 倍にする */
export function zoom(v: View, by: number, px: number, py: number): View {
  const s = keep(v.s * by);
  return { s, x: v.x + px / v.s - px / s, y: v.y + py / v.s - py / s };
}

/** `r` がまるごと入る所。`most` より大きくはしない */
export function fit(r: Rect, room: Room, margin: number, most = 1): View {
  const s = keep(Math.min(most, Math.max(1, room.w - margin * 2) / r.w, Math.max(1, room.h - margin * 2) / r.h));
  return { s, x: r.x + r.w / 2 - room.w / s / 2, y: r.y + r.h / 2 - room.h / s / 2 };
}

/** 端まで行っても、全体のどこかが必ず見えているように */
export function hold(v: View, all: Rect, room: Room): View {
  const pad = 80 / v.s;
  return {
    s: v.s,
    x: Math.min(all.x + all.w - pad, Math.max(all.x + pad - room.w / v.s, v.x)),
    y: Math.min(all.y + all.h - pad, Math.max(all.y + pad - room.h / v.s, v.y)),
  };
}

/** a から b へ動く途中(t は 0〜1)。寄りながら動いても、まっすぐ進んで見えるように */
export function between(a: View, b: View, room: Room, t: number): View {
  if (t >= 1) return b;
  const e = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
  const s = a.s * (b.s / a.s) ** e;
  const far = 1 / b.s - 1 / a.s;
  const m = Math.abs(far) < 1e-6 ? e : (1 / s - 1 / a.s) / far;
  const mid = (v: View) => ({ x: v.x + room.w / v.s / 2, y: v.y + room.h / v.s / 2 });
  const [p, q] = [mid(a), mid(b)];
  return { s, x: p.x + (q.x - p.x) * m - room.w / s / 2, y: p.y + (q.y - p.y) * m - room.h / s / 2 };
}
