// 全体の縮図。いま見ている範囲と、選んでいる文が出ている場面(レーダーのような波紋)を出す
import { useEffect, useRef } from "react";
import type { Plan, Rect } from "./layout.ts";
import type { Colors } from "./board.tsx";

const WIDTH = 260;
const TALL = 200;
/** 端の場面の波紋も見えるように、まわりを空ける */
const EDGE = 10;
/** 波紋が1度広がる時間(ミリ秒)と、いちばん大きいときの半径 */
const PERIOD = 2200;
const REACH = 26;

export interface Hit {
  /** 場面の名前 */
  id: string;
  /** その場面で、はじめに出ている所(キャンバスの上の点) */
  x: number;
  y: number;
  cut: boolean;
}

export function Minimap(p: { plan: Plan; view: Rect; hits: Hit[]; cuts: ReadonlySet<string>; now?: string; still: boolean; colors: Colors; onJump: (x: number, y: number) => void; onHit: (id: string) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const k = Math.min(WIDTH / p.plan.w, TALL / p.plan.h);
  const [w, h] = [Math.max(80, p.plan.w * k + EDGE * 2), Math.max(50, p.plan.h * k + EDGE * 2)];
  const now = p.hits.find((x) => x.id === p.now);
  const latest = useRef(p);
  latest.current = p;

  const draw = (t: number) => {
    const c = ref.current;
    if (!c) return;
    const { plan, view, hits, cuts, now, still, colors } = latest.current;
    const dpr = devicePixelRatio;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) [c.width, c.height] = [Math.round(w * dpr), Math.round(h * dpr)];
    const g = c.getContext("2d")!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    g.translate(EDGE, EDGE);
    const on = new Set(hits.map((x) => x.id));
    for (const f of plan.frames) {
      g.globalAlpha = hits.length && !on.has(f.id) ? 0.35 : 0.8;
      g.fillStyle = cuts.has(f.id) ? colors.red : colors.soft;
      g.fillRect(f.x * k, f.y * k, Math.max(2, f.w * k), Math.max(2, f.h * k));
    }
    // 波紋。動きを減らす設定なら、代わりに点を濃く大きくする
    hits.forEach((x, i) => {
      const [cx, cy] = [x.x * k, x.y * k];
      g.strokeStyle = g.fillStyle = colors.pencil;
      if (!still) {
        for (const lag of [0, 0.5]) {
          // 少しずつずらして、場所ごとに見分けられるように
          const a = (t / PERIOD + lag + (i % 5) * 0.09) % 1;
          g.globalAlpha = (1 - a) * 0.9;
          g.lineWidth = 1.5;
          g.beginPath();
          g.arc(cx, cy, 2 + a * REACH, 0, Math.PI * 2);
          g.stroke();
        }
      }
      g.globalAlpha = 1;
      g.beginPath();
      g.arc(cx, cy, still ? 5 : 3, 0, Math.PI * 2);
      g.fill();
      if (x.id === now) {
        g.lineWidth = 2;
        g.strokeStyle = colors.ink;
        g.beginPath();
        g.arc(cx, cy, still ? 7 : 5, 0, Math.PI * 2);
        g.stroke();
      }
    });
    g.globalAlpha = 1;
    g.lineWidth = 1.5;
    g.strokeStyle = colors.ink;
    const [x0, y0] = [Math.max(1 - EDGE, view.x * k), Math.max(1 - EDGE, view.y * k)];
    const [x1, y1] = [Math.min(w - EDGE - 1, (view.x + view.w) * k), Math.min(h - EDGE - 1, (view.y + view.h) * k)];
    if (x1 > x0 && y1 > y0) g.strokeRect(x0, y0, x1 - x0, y1 - y0);
  };

  const moving = !p.still && p.hits.length > 0;
  useEffect(() => {
    if (moving) return;
    draw(0);
  });
  useEffect(() => {
    if (!moving) return;
    let id = requestAnimationFrame(function tick(t) {
      draw(t);
      id = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(id);
  }, [moving, w, h]);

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
