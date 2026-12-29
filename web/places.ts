// 文が、どの場面のどこに出ているか
import { type Box, type Cut, type Shot, worse } from "../src/protocol.ts";
import type { Rect } from "./layout.ts";

/** 文が出ている所の1つ。行が分かれていても1つと数える */
export interface Place {
  /** 出ている場面 */
  frame: string;
  key: string;
  /** その場面の、同じ文の何番目か */
  n: number;
  boxes: Box[];
  cut: Cut;
}

export const nameOf = (p: Place) => `${p.frame}|${p.key}|${p.n}`;

const known = new WeakMap<Shot, Place[]>();

/** 1つの場面に出ている文の場所を、上から順に */
export function placesOf(frame: string, shot: Shot | undefined): Place[] {
  if (!shot) return [];
  const had = known.get(shot);
  if (had) return had;
  const out = shot.uses.flatMap((u) => {
    const mine: Place[] = [];
    for (const b of u.boxes) {
      const last = mine.at(-1);
      if (b.more && last) {
        last.boxes.push(b);
        last.cut = worse(last.cut, b.cut);
      } else mine.push({ frame, key: u.key, n: mine.length, boxes: [b], cut: b.cut ?? false });
    }
    return mine;
  });
  out.sort((a, b) => a.boxes[0]!.y - b.boxes[0]!.y || a.boxes[0]!.x - b.boxes[0]!.x);
  known.set(shot, out);
  return out;
}

/** その点にある文。重なっていれば、いちばん小さいもの(文に差し込んだ文を選べるように) */
export function placeAt(places: Place[], x: number, y: number, slack = 0): Place | undefined {
  let best: { p: Place; area: number } | undefined;
  for (const p of places) {
    for (const b of p.boxes) {
      if (x < b.x - slack || y < b.y - slack || x > b.x + b.w + slack || y > b.y + b.h + slack) continue;
      if (!best || b.w * b.h < best.area) best = { p, area: b.w * b.h };
    }
  }
  return best?.p;
}

/** 場所を囲む枠 */
export function around(boxes: Box[]): Rect {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y };
}

export interface Found {
  /** 出ている所の数 */
  places: number;
  /** 出ている場面 */
  frames: Set<string>;
  /** 使ってはいるが、写っていない場面(触ると出る説明など) */
  hidden: Set<string>;
  /** 見切れた所がある */
  clipped: boolean;
  /** 省略された所がある */
  short: boolean;
}

/** キーごとの、出ている所のまとめ */
export function find(shots: Record<string, Shot>): Map<string, Found> {
  const out = new Map<string, Found>();
  for (const [id, s] of Object.entries(shots)) {
    for (const u of s.uses) {
      let f = out.get(u.key);
      if (!f) out.set(u.key, (f = { places: 0, frames: new Set(), hidden: new Set(), clipped: false, short: false }));
      f.places += u.boxes.filter((b, i) => !i || !b.more).length;
      (u.boxes.length ? f.frames : f.hidden).add(id);
      f.clipped ||= u.cut === true;
      f.short ||= u.cut === "ellipsis" || u.boxes.some((b) => b.cut === "ellipsis");
    }
  }
  return out;
}
