// 全体の縮図。いま見ている範囲と、選んでいる文が出ている場面(点)を出す
import { useEffect, useRef } from "react";
import { type Cut } from "../src/protocol.ts";
import type { Plan, Rect } from "./layout.ts";
import type { Colors } from "./board.tsx";

export const WIDTH = 260;
export const TALL = 200;
/** 端の場面の点も見えるように、まわりを空ける */
const EDGE = 10;

export interface Hit {
  /** 場面の名前 */
  id: string;
  /** その場面で、はじめに出ている所(キャンバスの上の点) */
  x: number;
  y: number;
  cut: Cut;
}

export function Minimap(p: { plan: Plan; view: Rect; hits: Hit[]; cuts: ReadonlyMap<string, Cut>; now?: string; colors: Colors; onJump: (x: number, y: number) => void; onHit: (id: string) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const k = Math.min(WIDTH / p.plan.w, TALL / p.plan.h);
  const [w, h] = [Math.max(80, p.plan.w * k + EDGE * 2), Math.max(50, p.plan.h * k + EDGE * 2)];
  const now = p.hits.find((x) => x.id === p.now);
  const latest = useRef(p);
  latest.current = p;

  const draw = () => {
    const c = ref.current;
    if (!c) return;
    const { plan, view, hits, cuts, now, colors } = latest.current;
    const dpr = devicePixelRatio;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) [c.width, c.height] = [Math.round(w * dpr), Math.round(h * dpr)];
    const g = c.getContext("2d")!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    g.translate(EDGE, EDGE);
    const on = new Set(hits.map((x) => x.id));
    for (const f of plan.frames) {
      g.globalAlpha = hits.length && !on.has(f.id) ? 0.35 : 0.8;
      g.fillStyle = cuts.get(f.id) === true ? colors.red : cuts.get(f.id) ? colors.amber : colors.soft;
      g.fillRect(f.x * k, f.y * k, Math.max(2, f.w * k), Math.max(2, f.h * k));
    }
    for (const x of hits) {
      const [cx, cy] = [x.x * k, x.y * k];
      g.globalAlpha = 1;
      g.fillStyle = colors.pencil;
      g.beginPath();
      g.arc(cx, cy, 3, 0, Math.PI * 2);
      g.fill();
      if (x.id !== now) continue;
      g.lineWidth = 2;
      g.strokeStyle = colors.ink;
      g.beginPath();
      g.arc(cx, cy, 5, 0, Math.PI * 2);
      g.stroke();
    }
    g.globalAlpha = 1;
    g.lineWidth = 1.5;
    g.strokeStyle = colors.ink;
    const [x0, y0] = [Math.max(1 - EDGE, view.x * k), Math.max(1 - EDGE, view.y * k)];
    const [x1, y1] = [Math.min(w - EDGE - 1, (view.x + view.w) * k), Math.min(h - EDGE - 1, (view.y + view.h) * k)];
    if (x1 > x0 && y1 > y0) g.strokeRect(x0, y0, x1 - x0, y1 - y0);
  };

  useEffect(draw);

  const from = useRef<{ x: number; y: number; moved: boolean }>(undefined);
  const point = (e: React.PointerEvent) => {
    const r = ref.current!.getBoundingClientRect();
    return { x: e.clientX - r.left - EDGE, y: e.clientY - r.top - EDGE };
  };
  return (
    <div className="minimap"><canvas
      ref={ref}
      data-now={now && `${now.x * k + EDGE},${now.y * k + EDGE}`}
      style={{ width: w, height: h }}
      role="img"
      aria-label={p.hits.length ? `全体の縮図。選んでいる文が ${p.hits.length} 場面に出ている` : "全体の縮図"}
      onPointerDown={(e) => {
        if (e.button) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        from.current = { ...point(e), moved: false };
      }}
      onPointerMove={(e) => {
        const f = from.current;
        if (!f) return;
        const q = point(e);
        if (!f.moved && Math.hypot(q.x - f.x, q.y - f.y) < 4) return;
        f.moved = true;
        p.onJump(q.x / k, q.y / k);
      }}
      onPointerCancel={() => (from.current = undefined)}
      onPointerUp={(e) => {
        const f = from.current;
        from.current = undefined;
        if (!f || f.moved) return;
        const q = point(e);
        const near = p.hits.map((x) => ({ x, d: Math.hypot(x.x * k - q.x, x.y * k - q.y) })).sort((a, b) => a.d - b.d)[0];
        if (near && near.d < 14) p.onHit(near.x.id);
        else p.onJump(q.x / k, q.y / k);
      }}
    /></div>
  );
}
