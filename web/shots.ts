import { useCallback, useEffect, useRef, useState } from "react";
import type { Shot } from "../src/protocol.ts";
import type { FrameView, ProjectView } from "../src/server.ts";

export type Texts = Record<string, string>;
/** 撮った画面と、そのときの文 */
export type Taken = FrameView & { texts: Texts };

export const idOf = (t: { renderer: string; scene: string; size: string }) => `${t.renderer}/${t.scene}/${t.size}`;
export const uses = (s: Shot | undefined, keys: ReadonlySet<string>) => !!s?.uses.some((u) => keys.has(u.key));

/** その画面に出ている文が、撮ったあとに変わったか */
const stale = (f: Taken | undefined, now: Texts) => !f || !!f.error || f.uses.some((u) => f.texts[u.key] !== now[u.key]);

/** 文が変わったら、その文を使っている画面だけを撮り直す。`first` に入る画面から先に撮る */
export function useShots(project: ProjectView, texts: Texts, first: ReadonlySet<string>, keep: () => string[]) {
  const [frames, setFrames] = useState<Record<string, Taken>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  /** 打ち替えてから、使われている画面が全部変わるまで */
  const [speed, setSpeed] = useState<{ count: number; failed: number; ms: number }>();
  const latest = useRef(frames);
  const front = useRef(first);
  front.current = first;

  const put = useCallback((f: Taken) => {
    // 撮れなかったものは、前に出ていた文を覚えておく(その文を選んでいるあいだ、わけを隠さないように)
    const was = latest.current[idOf(f)];
    latest.current = { ...latest.current, [idOf(f)]: f.error && was ? { ...f, uses: was.uses } : f };
    setFrames(latest.current);
  }, []);

  useEffect(() => {
    const at = performance.now();
    const targets = project.headless
      .flatMap((renderer) => project.scenes.flatMap((s) => s.sizes.map((z) => ({ renderer, scene: s.name, size: z.name }))))
      .filter((t) => stale(latest.current[idOf(t)], texts))
      .sort((a, b) => Number(uses(latest.current[idOf(b)], front.current)) - Number(uses(latest.current[idOf(a)], front.current)));
    if (!targets.length) return setBusy(false);
    const stop = new AbortController();
    const run = async () => {
      setBusy(true);
      setError(undefined);
      const res = await fetch("/api/render", { method: "POST", body: JSON.stringify({ copy: texts, targets, keep: [...keep(), ...Object.values(latest.current).flatMap((f) => f.image ?? [])] }), signal: stop.signal });
      if (!res.ok || !res.body) throw new Error(((await res.json()) as { error: string }).error);
      const shown: Promise<void>[] = [];
      let failed = 0;
      const take = async (line: string) => {
        const f = JSON.parse(line) as FrameView;
        if (!f.scene) throw new Error(f.error ?? "撮れない");
        if (f.error) failed++;
        // 読み終えてから入れ替える(白く抜けないように)
        if (f.image) {
          const img = new Image();
          img.src = f.image;
          await img.decode();
        }
        if (!stop.signal.aborted) put({ ...f, texts });
      };
      let rest = "";
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      for (;;) {
        const { done, value } = await reader.read();
        const lines = (rest + (value ?? "")).split("\n");
        rest = lines.pop()!;
        for (const l of lines) shown.push(take(l));
        if (done) break;
      }
      await Promise.all(shown);
      if (stop.signal.aborted) return;
      requestAnimationFrame(() => setSpeed({ count: targets.length - failed, failed, ms: performance.now() - at }));
      setBusy(false);
    };
    // 続けて打っているあいだは、頼みを重ねない
    const timer = setTimeout(() => {
      run().catch((e: Error) => {
        if (stop.signal.aborted) return;
        setBusy(false);
        setError(e.message);
      });
    }, 40);
    return () => {
      clearTimeout(timer);
      stop.abort();
    };
  }, [texts]);

  return { frames, busy, error, speed };
}
