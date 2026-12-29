// 場面を並べたキャンバス。遠くからは小さい絵を1枚の canvas に描き、近づいた所だけを本物の細かさで出す
import { type Ref, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Copy } from "../src/copy.ts";
import { type Cut, type LiveMessage, type LiveShow, worse } from "../src/protocol.ts";
import type { ProjectView } from "../src/server.ts";
import { CAPTION, type Frame, HEAD, type Plan, type Rect } from "./layout.ts";
import { type Hit, Minimap, TALL, WIDTH } from "./minimap.tsx";
import { patch } from "./patch.ts";
import { around, nameOf, type Place, placeAt, placesOf } from "./places.ts";
import { type Taken, type Texts, THUMB } from "./shots.ts";
import { between, fit, hold, meets, type Room, seenRect, type View, zoom } from "./view.ts";
import { ways } from "./ways.ts";

export interface BoardHandle {
  /** いま見えている場面 */
  seen: () => ReadonlySet<string>;
}

const COLORS = ["desk", "paper", "ink", "soft", "line", "pencil", "red", "amber"] as const;
export type Colors = Record<(typeof COLORS)[number], string>;

/** 絵の上の印の色。見切れ・省略・ふつう */
const markOf = (cut: Cut | undefined) => (cut === true ? "#ff5a36" : cut ? "#e3b62f" : "#3d9bff");

/** 絵(canvas)に使う色。明るい・暗いが変わったら読み直す */
function useColors(): Colors {
  const read = () => {
    const e = document.createElement("i");
    document.body.append(e);
    const got = Object.fromEntries(COLORS.map((c) => ((e.style.color = `var(--${c})`), [c, getComputedStyle(e).color]))) as Colors;
    e.remove();
    return got;
  };
  const [colors, set] = useState(read);
  useEffect(() => {
    const m = matchMedia("(prefers-color-scheme: dark)");
    const again = () => set(read());
    m.addEventListener("change", again);
    return () => m.removeEventListener("change", again);
  }, []);
  return colors;
}

function useStill(): boolean {
  const m = useMemo(() => matchMedia("(prefers-reduced-motion: reduce)"), []);
  const [still, set] = useState(m.matches);
  useEffect(() => {
    const again = () => set(m.matches);
    m.addEventListener("change", again);
    return () => m.removeEventListener("change", again);
  }, []);
  return still;
}

const FLY = 320;
const mac = /Mac|iP(hone|ad)/.test(navigator.platform);
const isField = (t: EventTarget | null) => t instanceof HTMLElement && !!t.closest("input:not([type=checkbox]), textarea, select");

export function Board(p: {
  ref?: Ref<BoardHandle>;
  plan: Plan;
  project: ProjectView;
  frames: Record<string, Taken>;
  before: Record<string, Taken>;
  copy: Copy;
  texts: Texts;
  /** 選んでいる文のキー。空なら、何も選んでいない */
  keys: ReadonlySet<string>;
  /** 選んでいるもの(変わったら、見えている所へ寄る) */
  picked?: string;
  /** 選んでいる文が出ている所(並んでいる順) */
  places: Place[];
  onPick: (key: string) => void;
  onClear: () => void;
}) {
  const { plan, frames, keys, places } = p;
  const colors = useColors();
  const still = useStill();
  const box = useRef<HTMLDivElement>(null);
  const under = useRef<HTMLCanvasElement>(null);
  const over = useRef<HTMLCanvasElement>(null);
  const [room, setRoom] = useState<Room>({ w: 0, h: 0 });
  const [view, setView] = useState<View>({ x: 0, y: 0, s: 0.1 });
  const [now, setNow] = useState<string>();
  const [hover, setHover] = useState<{ place: Place; x: number; y: number }>();
  const at = useRef(view);
  const flying = useRef(0);
  const queued = useRef(0);
  const byId = useMemo(() => new Map(plan.frames.map((f) => [f.id, f])), [plan]);
  const latest = useRef({ plan, room, places, byId });
  latest.current = { plan, room, places, byId };

  // ---- 動かす ----

  const look = useCallback((v: View) => {
    at.current = hold(v, latest.current.plan, latest.current.room);
    // 1コマに何度動いても、描くのは1度
    queued.current ||= requestAnimationFrame(() => {
      queued.current = 0;
      setView(at.current);
    });
  }, []);
  const move = useCallback((v: View) => {
    cancelAnimationFrame(flying.current);
    look(v);
  }, []);
  const fly = useCallback((to: View) => {
    cancelAnimationFrame(flying.current);
    if (still) return look(to);
    const from = at.current;
    const start = performance.now();
    flying.current = requestAnimationFrame(function step(t) {
      const k = Math.min(1, Math.max(0, (t - start) / FLY));
      look(between(from, to, latest.current.room, k));
      if (k < 1) flying.current = requestAnimationFrame(step);
    });
  }, [still]);

  const whole = useCallback(() => fly(fit(latest.current.plan, latest.current.room, 40)), [fly]);
  /** 1枚がまるごと入るように寄る(切り取ると、どこの絵か分からなくなるので)。下は、ボタンの分を空ける */
  const near = useCallback((id: string) => {
    const f = latest.current.byId.get(id);
    if (!f) return;
    const x = f.old?.x ?? f.x;
    fly(fit({ x, y: f.y - CAPTION, w: f.x + f.w - x, h: f.h + CAPTION }, { ...latest.current.room, h: latest.current.room.h - 48 }, 20, 1.5));
  }, [fly]);
  const show = useCallback((q: Place | undefined) => {
    if (!q) return;
    setNow(nameOf(q));
    near(q.frame);
  }, [near]);

  const spot = Math.max(0, places.findIndex((q) => nameOf(q) === now));
  const go = (by: number) => places.length && show(places[(spot + by + places.length) % places.length]);

  // はじめと、並べ方が変わったとき
  const first = useRef(true);
  const was = useRef(plan);
  useLayoutEffect(() => {
    const e = box.current!;
    const o = new ResizeObserver(() => setRoom({ w: e.clientWidth, h: e.clientHeight }));
    o.observe(e);
    return () => o.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (!room.w || !room.h) return;
    if (first.current) {
      first.current = false;
      at.current = fit(plan, room, 40);
      setView(at.current);
    } else if (was.current !== plan) {
      // 真ん中に見えていた1枚を、同じ所に見せ続ける
      const v = at.current;
      const c = { x: v.x + room.w / v.s / 2, y: v.y + room.h / v.s / 2 };
      const old = was.current.frames.map((f) => ({ f, d: Math.hypot(f.x + f.w / 2 - c.x, f.y + f.h / 2 - c.y) })).sort((a, b) => a.d - b.d)[0]?.f;
      const f = old && byId.get(old.id);
      // 寄っていたなら、並べた2枚がまるごと入るように寄り直す
      if (f && f.w * v.s > room.w * 0.45) near(f.id);
      else if (f) move({ s: v.s, x: v.x + f.x - old.x, y: v.y + f.y - old.y });
    }
    was.current = plan;
  }, [room, plan]);

  // 選んだものが見えていなければ、はじめの所へ。見えていれば動かさない
  const clicked = useRef(false);
  const settled = useRef<string>(undefined);
  useEffect(() => {
    if (settled.current === p.picked) return;
    // 撮れるまで待つ
    if (p.picked && !places.length) return;
    settled.current = p.picked;
    if (clicked.current || !places.length) return void (clicked.current = false);
    const v = seenRect(at.current, room);
    const inside = places.find((q) => {
      const f = byId.get(q.frame)!;
      const b = around(q.boxes);
      return b.x + f.x > v.x && b.y + f.y > v.y && b.x + b.w + f.x < v.x + v.w && b.y + b.h + f.y < v.y + v.h;
    });
    if (inside) setNow(nameOf(inside));
    else show(places[0]);
  }, [p.picked, places]);

  // ---- 見えているもの ----

  const sight = seenRect(view, room);
  const visible = plan.frames.filter((f) => meets({ x: f.old?.x ?? f.x, y: f.y - CAPTION, w: f.w + (f.old ? f.w + 20 : 0), h: f.h + CAPTION }, sight));
  const fine = view.s * devicePixelRatio;
  /** 小さい絵では粗く見える大きさになったら、本物を出す */
  const close = (f: Frame) => f.w * fine > THUMB * 1.3;
  const seen = useRef(new Set<string>());
  seen.current = new Set(visible.map((f) => f.id));
  useImperativeHandle(p.ref, () => ({ seen: () => seen.current }), []);

  const X = (x: number) => (x - view.x) * view.s;
  const Y = (y: number) => (y - view.y) * view.s;

  // ---- 描く ----

  const sheet = (c: HTMLCanvasElement) => {
    const dpr = devicePixelRatio;
    const [w, h] = [Math.round(room.w * dpr), Math.round(room.h * dpr)];
    if (c.width !== w || c.height !== h) [c.width, c.height] = [w, h];
    const g = c.getContext("2d")!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, room.w, room.h);
    return g;
  };

  useLayoutEffect(() => {
    if (!room.w) return;
    const g = sheet(under.current!);
    const s = view.s;
    const paper = (r: Rect, t: Taken | undefined) => {
      const [x, y, w, h] = [X(r.x), Y(r.y), r.w * s, r.h * s];
      g.fillStyle = colors.paper;
      g.fillRect(x, y, w, h);
      if (t?.thumb && !t.error) g.drawImage(t.thumb, x, y, w, h);
      else if (t && !t.error) {
        // 絵に写せない画面は、文のある所だけを帯で見せる
        g.fillStyle = colors.line;
        for (const u of t.uses) for (const b of u.boxes) g.fillRect(x + b.x * s, y + b.y * s, b.w * s, b.h * s);
      }
      g.strokeStyle = t?.error ? colors.red : colors.line;
      g.lineWidth = 1;
      g.strokeRect(x - 0.5, y - 0.5, w + 1, h + 1);
    };
    for (const f of visible) {
      if (f.old) paper(f.old, p.before[f.id]);
      paper(f, frames[f.id]);
    }
    // 操作の順に、次の場面へ矢印
    g.strokeStyle = colors.soft;
    g.lineWidth = Math.max(1, Math.min(3, 8 * s));
    for (const l of plan.lanes) {
      if (!meets(l, sight)) continue;
      const steps = l.frames.filter((f) => f.step);
      steps.forEach((f, i) => {
        const n = steps.slice(i + 1).find((x) => x.step!.n !== f.step!.n);
        const last = steps.findLast((x) => x.step!.n === f.step!.n) === f;
        if (!n || !last) return;
        const [x0, x1, y] = [X(f.x + f.w) + 18 * s, X(n.old?.x ?? n.x) - 18 * s, Y(f.y + Math.min(f.h, n.h) / 2)];
        const a = Math.min(12, 22 * s);
        g.beginPath();
        g.moveTo(x0, y);
        g.lineTo(x1, y);
        g.moveTo(x1 - a, y - a);
        g.lineTo(x1, y);
        g.lineTo(x1 - a, y + a);
        g.stroke();
      });
    }
  });

  useLayoutEffect(() => {
    if (!room.w) return;
    const g = sheet(over.current!);
    const s = view.s;
    const on = keys.size > 0;
    /** 遠くからでも見えるように、小さすぎる枠は広げる */
    const at = (f: Frame, r: Rect, pad: number) => {
      const w = Math.max(r.w * s + pad * 2, 7);
      const h = Math.max(r.h * s + pad * 2, 5);
      return [X(f.x + r.x + r.w / 2) - w / 2, Y(f.y + r.y + r.h / 2) - h / 2, w, h] as const;
    };
    for (const f of visible) {
      const t = frames[f.id];
      if (!t || t.error) continue;
      const all = placesOf(f.id, t);
      const mine = on ? all.filter((q) => keys.has(q.key)) : [];
      if (on) {
        // 選んでいる文のほかを暗くする。出ていない場面は、もっと暗く
        g.fillStyle = `rgb(8 11 13 / ${mine.length ? 0.15 : 0.35})`;
        g.fillRect(X(f.x), Y(f.y), f.w * s, f.h * s);
        for (const q of mine) for (const b of q.boxes) g.clearRect(...at(f, b, 2));
      }
      // 動いている画面はすぐ描き終わるので、仮に描くのは画像だけ
      if (t.img && t.image && close(f)) {
        for (const q of all) {
          const [old, next] = [t.texts[q.key], p.texts[q.key]];
          if (old === undefined || next === undefined || old === next) continue;
          g.save();
          g.beginPath();
          g.rect(X(f.x), Y(f.y), f.w * s, f.h * s);
          g.clip();
          g.translate(X(f.x), Y(f.y));
          g.scale(s, s);
          patch(g, t.img, q, old, next, p.copy.messages[q.key]);
          g.restore();
        }
      }
      // 見切れた所と、省略された所
      if (f.w * s > 160) {
        for (const q of all) for (const b of q.boxes) {
          if (!b.cut) continue;
          g.fillStyle = markOf(b.cut);
          g.fillRect(X(f.x + b.x), Y(f.y + b.y + b.h) - 1, b.w * s, 2);
        }
      }
      for (const q of mine) {
        const current = nameOf(q) === nameOf(places[spot] ?? q);
        g.save();
        g.strokeStyle = g.shadowColor = markOf(q.cut);
        g.lineWidth = current ? 3 : 1.75;
        // 影は重いので、たくさん見えている遠くでは付けない
        if (close(f)) g.shadowBlur = current ? 16 : 8;
        for (const b of q.boxes) {
          g.beginPath();
          g.roundRect(...at(f, b, 3), 3);
          g.stroke();
        }
        g.restore();
      }
      // 次の場面へ進むために触る所
      const touch = !on && close(f) && f.step?.at ? all.find((q) => q.key === f.step!.at) : undefined;
      if (touch) {
        const [x, y, w, h] = at(f, around(touch.boxes), 5);
        g.strokeStyle = "#ffb340";
        g.lineWidth = 2;
        g.setLineDash([5, 4]);
        g.beginPath();
        g.roundRect(x, y, w, h, 6);
        g.stroke();
        g.setLineDash([]);
      }
    }
    if (hover && seen.current.has(hover.place.frame) && !keys.has(hover.place.key)) {
      g.strokeStyle = "#3d9bff";
      g.lineWidth = 1.5;
      for (const b of hover.place.boxes) g.strokeRect(...at(byId.get(hover.place.frame)!, b, 2));
    }
  });

  // ---- 触る ----

  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const drag = useRef<{ x: number; y: number; moved: boolean }>(undefined);
  const spotOf = (e: { clientX: number; clientY: number }) => {
    const r = box.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const hit = (q: { x: number; y: number }) => {
    const v = at.current;
    const [x, y] = [v.x + q.x / v.s, v.y + q.y / v.s];
    const f = plan.frames.find((f) => x >= f.x && y >= f.y && x < f.x + f.w && y < f.y + f.h);
    const t = f && frames[f.id];
    return { frame: f, place: t && !t.error ? placeAt(placesOf(f.id, t), x - f.x, y - f.y, 3 / v.s) : undefined };
  };

  useEffect(() => {
    // ボタンやミニマップの上でつまんでも、ページごと拡大されないように、まわりも受ける
    const e = box.current!.parentElement!;
    const wheel = (w: WheelEvent) => {
      w.preventDefault();
      const k = w.deltaMode === 1 ? 16 : w.deltaMode === 2 ? 400 : 1;
      const v = at.current;
      // つまむ動きは、ブラウザが ctrl を付けた wheel で届ける
      if (w.ctrlKey || w.metaKey) {
        const q = spotOf(w);
        const by = Math.max(-60, Math.min(60, w.deltaY * k));
        move(zoom(v, Math.exp(-by * 0.01), q.x, q.y));
      } else move({ s: v.s, x: v.x + (w.deltaX * k) / v.s, y: v.y + (w.deltaY * k) / v.s });
    };
    // Safari は、つまむ動きを別の知らせで届ける
    let scale = 1;
    const begin = (g: Event) => {
      g.preventDefault();
      scale = 1;
    };
    const change = (g: Event) => {
      g.preventDefault();
      const { scale: s, clientX, clientY } = g as Event & { scale: number; clientX: number; clientY: number };
      // 指で触る画面では、下の pointer のほうで動かす
      if (pointers.current.size) return;
      const q = spotOf({ clientX, clientY });
      move(zoom(at.current, s / scale, q.x, q.y));
      scale = s;
    };
    e.addEventListener("wheel", wheel, { passive: false });
    e.addEventListener("gesturestart", begin);
    e.addEventListener("gesturechange", change);
    return () => {
      e.removeEventListener("wheel", wheel);
      e.removeEventListener("gesturestart", begin);
      e.removeEventListener("gesturechange", change);
    };
  }, []);

  const down = (e: React.PointerEvent) => {
    if (e.button > 1) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, spotOf(e));
    // 2本目の指が付いたら、押したことにはしない
    drag.current = { ...spotOf(e), moved: pointers.current.size > 1 };
    cancelAnimationFrame(flying.current);
  };
  const moved = (e: React.PointerEvent) => {
    const q = spotOf(e);
    const old = pointers.current.get(e.pointerId);
    if (!old || !drag.current) {
      if (e.pointerType === "touch") return;
      const { place } = hit(q);
      if ((place && nameOf(place)) !== (hover && nameOf(hover.place))) setHover(place && { place, ...q });
      return;
    }
    if (!drag.current.moved && Math.hypot(q.x - drag.current.x, q.y - drag.current.y) < 4) return;
    drag.current.moved = true;
    if (hover) setHover(undefined);
    const v = at.current;
    const others = [...pointers.current].filter(([id]) => id !== e.pointerId);
    pointers.current.set(e.pointerId, q);
    const o = others[0]?.[1];
    if (!o) return move({ s: v.s, x: v.x - (q.x - old.x) / v.s, y: v.y - (q.y - old.y) / v.s });
    // 2本の指:間の広がりで拡大し、真ん中の動きで動かす
    const by = Math.hypot(q.x - o.x, q.y - o.y) / Math.max(1, Math.hypot(old.x - o.x, old.y - o.y));
    const z = zoom(v, by, (old.x + o.x) / 2, (old.y + o.y) / 2);
    move({ s: z.s, x: z.x - (q.x - old.x) / 2 / z.s, y: z.y - (q.y - old.y) / 2 / z.s });
  };
  const up = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    const d = drag.current;
    if (!pointers.current.size) drag.current = undefined;
    if (!d || d.moved || e.button) return;
    const { frame, place } = hit(d);
    if (place) {
      clicked.current = !keys.has(place.key);
      setNow(nameOf(place));
      if (clicked.current) p.onPick(place.key);
    } else if (!frame) p.onClear();
  };
  const lost = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (!pointers.current.size) drag.current = undefined;
  };

  const center = (by: number) => fly(zoom(at.current, by, room.w / 2, room.h / 2));
  const closer = () => (places.length ? show(places[spot]) : near(plan.frames.map((f) => ({ f, d: Math.hypot(f.x + f.w / 2 - sight.x - sight.w / 2, f.y + f.h / 2 - sight.y - sight.h / 2) })).sort((a, b) => a.d - b.d)[0]?.f.id ?? ""));

  const press = (e: KeyboardEvent) => {
    if (e.isComposing) return;
    // 文を打っているあいだも使えるように、これだけは書く欄の中でも受ける
    if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "g") {
      e.preventDefault();
      return go(e.shiftKey ? -1 : 1);
    }
    if (isField(e.target)) {
      if (e.key === "Escape") box.current?.focus();
      return;
    }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const v = at.current;
    const pan = (x: number, y: number) => {
      // 一覧の中では、ふつうの送りのままにする
      if (e.target !== box.current && e.target !== document.body) return false;
      move({ s: v.s, x: v.x + (x * room.w * 0.15) / v.s, y: v.y + (y * room.h * 0.15) / v.s });
    };
    const act: Record<string, () => unknown> = {
      "1": whole,
      "2": closer,
      n: () => go(1),
      N: () => go(-1),
      p: () => go(-1),
      "+": () => center(1.4),
      "=": () => center(1.4),
      "-": () => center(1 / 1.4),
      ArrowLeft: () => pan(-1, 0),
      ArrowRight: () => pan(1, 0),
      ArrowUp: () => pan(0, -1),
      ArrowDown: () => pan(0, 1),
      Escape: p.onClear,
    };
    if (Object.hasOwn(act, e.key) && act[e.key]!() !== false) e.preventDefault();
  };
  const pressed = useRef(press);
  pressed.current = press;
  useEffect(() => {
    const f = (e: KeyboardEvent) => pressed.current(e);
    addEventListener("keydown", f);
    return () => removeEventListener("keydown", f);
  }, []);

  // ---- ミニマップ ----

  const hits = useMemo(() => {
    const out = new Map<string, Hit>();
    for (const q of places) {
      const had = out.get(q.frame);
      if (had) {
        had.cut = worse(had.cut, q.cut);
        continue;
      }
      const f = byId.get(q.frame)!;
      const b = around(q.boxes);
      out.set(q.frame, { id: q.frame, x: f.x + b.x + b.w / 2, y: f.y + b.y + b.h / 2, cut: q.cut });
    }
    return [...out.values()];
  }, [places, byId]);
  const cuts = useMemo(() => new Map(Object.entries(frames).map(([id, t]) => [id, t.error ? false : t.uses.reduce<Cut>((a, u) => (!keys.size || keys.has(u.key) ? worse(a, u.cut) : a), false)])), [frames, keys]);

  // 選んでいる文が、見えている範囲の外のどちらにあるか
  const signs = ways(places.map((q) => {
    const f = byId.get(q.frame)!;
    const b = around(q.boxes);
    return { x: X(f.x + b.x + b.w / 2), y: Y(f.y + b.y + b.h / 2), it: q };
  }), room, { w: WIDTH + 48, h: TALL + 48 });

  // 試し(scripts/e2e.ts)が、いまの場所を知るため
  const spotted = places[spot];
  const mid = spotted && around([spotted.boxes[0]!]);
  const home = spotted && byId.get(spotted.frame)!;
  const G = mac ? "⌘G" : "Ctrl+G";
  const real = (f: Frame, r: Rect, t: Taken | undefined, old?: boolean) => {
    if (!close(f) || !meets(r, sight)) return null;
    const live = !old && t && !t.error && !t.img ? p.project.live.find((l) => l.name === f.renderer) : undefined;
    const inside = t?.error ? <pre>{t.error}</pre> : t?.img ? <img src={t.img.src} alt={`${f.scene.title}(${old ? "打ち替える前" : f.size.name})`} draggable={false} /> : live ? <Live live={live} scene={f.scene.name} texts={p.texts} /> : null;
    return inside && (
      <div key={`${f.id}${old ? "/old" : ""}`} className="paper" data-frame={f.id} style={{ width: f.w, height: f.h, transform: `translate(${X(r.x)}px, ${Y(r.y)}px) scale(${view.s})` }}>{inside}</div>
    );
  };

  return (
    <div className="board">
      <div
        ref={box}
        className={hover ? "field on-text" : "field"}
        role="application"
        aria-label="場面を並べたキャンバス。矢印で動かし、+ と − で拡大・縮小、1 で全体、2 で選んだもの、n と p で次と前"
        tabIndex={0}
        onPointerDown={down}
        onPointerMove={moved}
        onPointerUp={up}
        onPointerCancel={lost}
        onPointerLeave={() => setHover(undefined)}
        onDoubleClick={(e) => {
          const { frame } = hit(spotOf(e));
          if (frame) near(frame.id);
        }}
        data-at={mid && home && `${X(home.x + mid.x + mid.w / 2)},${Y(home.y + mid.y + mid.h / 2)}`}
        data-view={`${view.x},${view.y},${view.s}`}
      >
        <canvas ref={under} />
        {visible.flatMap((f) => [f.old && real(f, f.old, p.before[f.id], true), real(f, f, frames[f.id])])}
        <canvas ref={over} />
        {plan.lanes.filter((l) => meets(l, sight)).map((l) => {
          const size = Math.max(11, Math.min(26, HEAD * view.s * 0.42));
          return (
            <div key={l.title} className="lane" style={{ transform: `translate(${X(l.x)}px, ${Y(l.y + HEAD) - size * 2.4 + (view.s > 0.055 ? 0 : 14)}px)`, fontSize: size, maxWidth: Math.max(60, l.w * view.s) }}>
              <h2>{l.title}</h2>
              {l.w * view.s > 150 && view.s > 0.055 && <p>{l.about}</p>}
            </div>
          );
        })}
        {visible.filter((f) => f.w * view.s > 170).map((f) => (
          <div key={f.id} className="caption" style={{ transform: `translate(${X(f.x)}px, ${Y(f.y)}px) translateY(-100%)`, width: f.w * view.s }}>
            <p>{f.step && <b>{f.step.n}</b>}{f.scene.title}{f.scene.over && <span>開いた状態</span>}{(f.scene.sizes.length > 1 || !f.step && !f.scene.over) && <span>{f.size.name} · {f.renderer}</span>}</p>
            {f.step?.do && CAPTION * view.s > 40 && <p className="do">{f.step.do}</p>}
          </div>
        ))}
        {hover && !keys.has(hover.place.key) && <p className="hint" style={{ transform: `translate(${Math.min(hover.x + 14, room.w - 260)}px, ${Math.min(hover.y + 18, room.h - 40)}px)` }}>押すと、この文を選ぶ</p>}
      </div>
      {signs.map((w) => {
        const what = `「${byId.get(w.to[0]!.frame)!.scene.title}」${w.to.length > 1 ? `など、この向きに ${w.to.length} か所` : ""}`;
        return (
          <button key={nameOf(w.to[0]!)} className={`way${["", " short-way", " cut-way"][Math.max(...w.to.map((q) => (q.cut === true ? 2 : q.cut ? 1 : 0)))]}`} tabIndex={-1} aria-label={`${what}へ`} title={`${what}(押すと、いちばん近い所へ)`} style={{ left: w.x, top: w.y }} onClick={() => show(w.to[0])}>
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" style={{ transform: `rotate(${w.turn}rad)` }}><path d="M2 8 H14 M9 3 L14 8 L9 13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
            {w.to.length > 1 && w.to.length}
          </button>
        );
      })}
      <div className="hud">
        {keys.size > 0 && (
          <div className="group" role="group" aria-label="出ている場所を送る">
            <button aria-label="前の場所" title={`前の場所(p・⇧${G})`} disabled={!places.length} onClick={() => go(-1)}>←</button>
            <output>{places.length ? `${spot + 1} / ${places.length}` : "0 / 0"}</output>
            <button aria-label="次の場所" title={`次の場所(n・${G})`} disabled={!places.length} onClick={() => go(1)}>→</button>
          </div>
        )}
        <div className="group" role="group" aria-label="見え方">
          <button aria-label="縮小" title="縮小(−)" onClick={() => center(1 / 1.4)}>−</button>
          <output>{Math.round(view.s * 100)}%</output>
          <button aria-label="拡大" title="拡大(+)" onClick={() => center(1.4)}>+</button>
          <button title="全体を見る(1)" onClick={whole}>全体<kbd>1</kbd></button>
          <button title="選んだものへ寄る(2)" onClick={closer}>寄る<kbd>2</kbd></button>
        </div>
      </div>
      <Minimap
        plan={plan}
        view={sight}
        hits={hits}
        cuts={cuts}
        now={places[spot]?.frame}
        colors={colors}
        onJump={(x, y) => move({ s: at.current.s, x: x - room.w / at.current.s / 2, y: y - room.h / at.current.s / 2 })}
        onHit={(id) => show(places.find((q) => q.frame === id))}
      />
    </div>
  );
}

/** 絵に写せない動いている画面。近づいた所だけ、そのまま動かして見せる(場所は、裏で開いたほうから取る) */
function Live(p: { live: ProjectView["live"][number]; scene: string; texts: Texts }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(0);
  const sent = useRef(0);
  useEffect(() => {
    const hear = (e: MessageEvent) => {
      if (e.source === frame.current?.contentWindow && (e.data as LiveMessage)?.type === "gera:ready") setReady((n) => n + 1);
    };
    addEventListener("message", hear);
    return () => removeEventListener("message", hear);
  }, []);
  useLayoutEffect(() => {
    if (ready) frame.current?.contentWindow?.postMessage({ type: "gera:show", id: ++sent.current, scene: p.scene, copy: p.texts } satisfies LiveShow, "*");
  }, [ready, p.scene, p.texts]);
  return <iframe ref={frame} src={p.live.src} title={p.scene} tabIndex={-1} sandbox={p.live.sandboxed ? "allow-scripts" : undefined} />;
}
