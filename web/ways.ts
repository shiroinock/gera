// 見えている範囲の外にある所を、画面の端のどこで指すか
import type { Room } from "./view.ts";

export interface Way<T> {
  /** しるしを置く所(画面の上の点) */
  x: number;
  y: number;
  /** 向き(ラジアン。右が 0、下が +) */
  turn: number;
  /** その向きにあるもの(近い順) */
  to: T[];
}

/** 端からの間。下は、ボタンの分を空ける */
const SIDE = 34;
const FOOT = 74;
/** これより近いしるしは、1つにまとめる */
const APART = 170;

/** `points` は画面の上の点。`corner` は、右下でミニマップが隠している大きさ */
export function ways<T>(points: { x: number; y: number; it: T }[], room: Room, corner: Room = { w: 0, h: 0 }): Way<T>[] {
  const [x0, y0, x1, y1] = [SIDE, SIDE, room.w - SIDE, room.h - FOOT];
  if (x1 - x0 < APART || y1 - y0 < APART) return [];
  const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
  const out: Way<T>[] = [];
  const far = points
    .filter((p) => p.x < 0 || p.y < 0 || p.x > room.w || p.y > room.h)
    .map((p) => ({ ...p, d: Math.hypot(p.x - cx, p.y - cy) }))
    .sort((a, b) => a.d - b.d);
  for (const p of far) {
    const [dx, dy] = [p.x - cx, p.y - cy];
    const k = Math.min(dx ? (dx > 0 ? x1 - cx : x0 - cx) / dx : Infinity, dy ? (dy > 0 ? y1 - cy : y0 - cy) / dy : Infinity);
    let [x, y] = [cx + dx * k, cy + dy * k];
    const [left, top] = [room.w - corner.w - SIDE, room.h - corner.h - SIDE / 2];
    // ミニマップの下に隠れるなら、近いほうの辺までずらす
    if (corner.w && x > left && y > top && left > x0 && top > y0) {
      if (x - left < y - top) x = left;
      else y = top;
    }
    const same = out.find((w) => Math.hypot(w.x - x, w.y - y) < APART);
    if (same) same.to.push(p.it);
    else out.push({ x, y, turn: Math.atan2(p.y - y, p.x - x), to: [p.it] });
  }
  return out;
}
