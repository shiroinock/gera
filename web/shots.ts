import { useCallback, useEffect, useRef, useState } from "react";
import type { Shot } from "../src/protocol.ts";
import type { FrameView, ProjectView } from "../src/server.ts";
import type { Target } from "../src/shoot.ts";
import { Studio } from "./studio.ts";

export type Texts = Record<string, string>;
/** 撮った画面と、そのときの文 */
export type Taken = FrameView & {
  texts: Texts;
  /** 読み終えた絵。無ければ、絵に写せない動いている画面 */
  img?: HTMLImageElement;
  /** 縮めて並べるときの、小さい絵 */
  thumb?: HTMLCanvasElement;
};

export const idOf = (t: Target) => `${t.renderer}/${t.scene}/${t.size}`;
export const uses = (s: Shot | undefined, keys: ReadonlySet<string>) => !!s?.uses.some((u) => keys.has(u.key));

/** 小さい絵の幅(画素) */
export const THUMB = 320;
/** 打つのが止まってから、レンダラーに撮り直しを頼むまで(ミリ秒)。決め方は docs/speed.md */
const PAUSE = 120;

/** その画面に出ている文が、撮ったあとに変わったか */
export const stale = (f: Taken | undefined, now: Texts) => !f || !!f.error || f.uses.some((u) => f.texts[u.key] !== now[u.key]);

async function load(src: string, width: number, height: number): Promise<Pick<Taken, "img" | "thumb">> {
  const img = new Image();
  img.src = src;
  await img.decode();
  img.dataset.width = String(width);
  const thumb = document.createElement("canvas");
  [thumb.width, thumb.height] = [THUMB, Math.round((THUMB * height) / width)];
  const g = thumb.getContext("2d")!;
  g.imageSmoothingQuality = "high";
  g.drawImage(img, 0, 0, thumb.width, thumb.height);
  return { img, thumb };
}

/**
 * 文が変わったら、その文を使っている画面だけを撮り直す。`first` の小さいものから先に撮る。
 * 動いている画面は打つそばから、レンダラーの画像は打つのが止まってから
 */
export function useShots(project: ProjectView, texts: Texts, first: (id: string, f: Taken | undefined) => number, keep: () => string[]) {
  const [frames, setFrames] = useState<Record<string, Taken>>({});
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string>();
  /** 打ち替えてから、使われている画面が全部変わるまで */
  const [speed, setSpeed] = useState<{ count: number; failed: number; ms: number }>();
  /** 動いている画面が読み直された回数 */
  const [again, setAgain] = useState(0);
  const latest = useRef(frames);
  const front = useRef(first);
  front.current = first;
  const pending = useRef<ReturnType<typeof setTimeout>>(undefined);
  const studios = useRef(new Map<string, Studio>());

  const flush = useCallback(() => {
    clearTimeout(pending.current);
    pending.current = undefined;
    setFrames(latest.current);
  }, []);
  const put = useCallback((f: Taken) => {
    // 撮れなかったものは、前に出ていた文を覚えておく(その文を選んでいるあいだ、わけを隠さないように)
    const was = latest.current[idOf(f)];
    latest.current = { ...latest.current, [idOf(f)]: f.error && was ? { ...f, uses: was.uses } : f };
    // 続けて届くものは、まとめて画面に出す
    pending.current ??= setTimeout(flush, 16);
  }, []);

  useEffect(() => {
    for (const l of project.live) {
      studios.current.set(l.name, new Studio(l, () => {
        latest.current = Object.fromEntries(Object.entries(latest.current).filter(([, f]) => f.renderer !== l.name));
        setAgain((n) => n + 1);
      }));
    }
    return () => {
      for (const s of studios.current.values()) s.close();
      studios.current.clear();
    };
  }, []);

  useEffect(() => {
    const at = performance.now();
    const wanted = (rs: { name: string; scenes: string[] }[]) =>
      rs
        .flatMap((r) => project.scenes.filter((s) => r.scenes.includes(s.name)).flatMap((s) => s.sizes.map((z) => ({ renderer: r.name, scene: s.name, size: z.name, width: z.width, height: z.height }))))
        .filter((t) => stale(latest.current[idOf(t)], texts))
        .map((t) => ({ t, rank: front.current(idOf(t), latest.current[idOf(t)]) }))
        .sort((a, b) => a.rank - b.rank)
        .map((x) => x.t);
    const lives = wanted(project.live);
    const heads = wanted(project.headless);
    if (!lives.length && !heads.length) return setBusy(false);
    const stop = new AbortController();
    let failed = 0;
    setBusy(true);
    setError(undefined);

    const take = async (f: FrameView, src: string | undefined) => {
      let drawn: Awaited<ReturnType<typeof load>> = {};
      // 読み終えてから入れ替える(白く抜けないように)
      if (src) drawn = await load(src, f.width, f.height).catch(() => ({}));
      if (src && !drawn.img) f = { ...f, error: "絵を読めない" };
      if (stop.signal.aborted) return;
      if (f.error) failed++;
      put({ ...f, ...drawn, texts });
    };

    const live = async (renderer: string) => {
      const shown: Promise<void>[] = [];
      for (const { width, height, ...t } of lives.filter((t) => t.renderer === renderer)) {
        const from = performance.now();
        try {
          const { picture, ...s } = await studios.current.get(renderer)!.shoot(t.scene, width, height, texts, stop.signal);
          shown.push(take({ ...t, ...s, took: performance.now() - from }, picture && `data:image/svg+xml;charset=utf-8,${encodeURIComponent(picture)}`));
        } catch (e) {
          if (stop.signal.aborted) return;
          shown.push(take({ ...t, width, height, uses: [], took: performance.now() - from, error: (e as Error).message }, undefined));
        }
      }
      await Promise.all(shown);
    };

    const head = async () => {
      if (!heads.length) return;
      // 続けて打っているあいだは、頼みを重ねない(はじめの1度は待たない)
      if (heads.some((t) => latest.current[idOf(t)])) await new Promise((ok) => setTimeout(ok, PAUSE));
      if (stop.signal.aborted) return;
      const targets = heads.map(({ renderer, scene, size }) => ({ renderer, scene, size }));
      const res = await fetch("/api/render", { method: "POST", body: JSON.stringify({ copy: texts, targets, keep: [...keep(), ...Object.values(latest.current).flatMap((f) => f.image ?? [])] }), signal: stop.signal });
      if (!res.ok || !res.body) throw new Error(((await res.json()) as { error: string }).error);
      const shown: Promise<void>[] = [];
      const line = (l: string) => {
        const f = JSON.parse(l) as FrameView;
        if (!f.scene) throw new Error(f.error ?? "撮れない");
        shown.push(take(f, f.image));
      };
      let rest = "";
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      for (;;) {
        const { done, value } = await reader.read();
        const lines = (rest + (value ?? "")).split("\n");
        rest = lines.pop()!;
        lines.forEach(line);
        if (done) break;
      }
      await Promise.all(shown);
    };

    void Promise.all([head(), ...project.live.map((l) => live(l.name))])
      .then(() => {
        if (stop.signal.aborted) return;
        flush();
        const count = lives.length + heads.length;
        requestAnimationFrame(() => setSpeed({ count: count - failed, failed, ms: performance.now() - at }));
        setBusy(false);
      })
      .catch((e: Error) => {
        if (stop.signal.aborted) return;
        stop.abort();
        flush();
        setBusy(false);
        setError(e.message);
      });
    return () => stop.abort();
  }, [texts, again]);

  return { frames, busy, error, speed };
}
