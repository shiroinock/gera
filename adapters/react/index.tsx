// React で描く画面を、gera の「リアルタイムの型」につなぐ(やり取りの形は docs/renderer.md)。
//   <Say k="inbox.from" args={{ task, who: <Say k="role.lead" /> }} />
import { createContext, Fragment, type ReactNode, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { parse } from "../../src/copy.ts";
import type { Box, LiveMessage, LiveShow, Use } from "../../src/protocol.ts";

type Texts = Record<string, string>;
const CopyContext = createContext<Texts>({});

/** 文言を配る。本番では、呼び名を埋めた文を渡すだけでよい */
export const CopyProvider = CopyContext.Provider;

/** 文を1つ出す */
export function Say({ k, args = {} }: { k: string; args?: Record<string, ReactNode> }) {
  const text = useContext(CopyContext)[k];
  return (
    <span data-gera={k}>
      {text === undefined
        ? `⟨${k}⟩`
        : parse(text).map((p, i) => <Fragment key={i}>{"text" in p ? p.text : "arg" in p ? args[p.arg] : null}</Fragment>)}
    </span>
  );
}

/** 要素の属性(placeholder・title など)に渡す文字列。場所は、その要素に `data-gera-attr={キー}` を付けると分かる */
export function useSay(k: string): string {
  const text = useContext(CopyContext)[k];
  return text === undefined ? `⟨${k}⟩` : parse(text).map((p) => ("text" in p ? p.text : "")).join("");
}

/** 省かれた(text-overflow・line-clamp・overflow: hidden)文か。文の場所が、はみ出しを隠す親の外に出ているかで見る */
function isCut(el: Element): boolean {
  const rects = [...el.getClientRects()];
  let [across, down] = [true, true];
  for (let e: Element | null = el; e && e !== document.documentElement; e = e.parentElement) {
    const s = getComputedStyle(e);
    if (s.display === "inline") continue;
    // スクロールできる中は、外に出ていても読める
    const scrolls = (o: string) => o === "auto" || o === "scroll";
    if (scrolls(s.overflowX)) across = false;
    if (scrolls(s.overflowY)) down = false;
    const box = e.getBoundingClientRect();
    const hides = (o: string) => o === "hidden" || o === "clip";
    if (across && hides(s.overflowX) && rects.some((r) => r.left < box.left - 1 || r.right > box.right + 1)) return true;
    // 行の高さのゆとりは、はみ出しに数えない
    if (down && hides(s.overflowY) && rects.some((r) => r.top + r.height / 2 > box.bottom || r.top + r.height / 2 < box.top)) return true;
  }
  return false;
}

/** いま出ている文を、全部集める */
export function collect(): Use[] {
  const uses = new Map<string, Use>();
  const add = (key: string, rects: Iterable<DOMRect>, cut: boolean) => {
    const u = uses.get(key) ?? { key, boxes: [] as Box[], cut: false };
    for (const r of rects) if (r.width && r.height) u.boxes.push({ x: r.x, y: r.y, w: r.width, h: r.height, cut });
    u.cut ||= cut;
    uses.set(key, u);
  };
  for (const el of document.querySelectorAll<HTMLElement>("[data-gera]")) add(el.dataset.gera!, el.getClientRects(), isCut(el));
  for (const el of document.querySelectorAll<HTMLElement>("[data-gera-attr]")) {
    add(el.dataset.geraAttr!, [el.getBoundingClientRect()], el instanceof HTMLInputElement && !el.value && el.scrollWidth > el.clientWidth + 1);
  }
  return [...uses.values()];
}

/** gera から届いたシーンと文で描き、描き終わるたびに、どこに何が出たかを返す */
export function GeraStage({ scenes }: { scenes: Record<string, ReactNode> }) {
  const [show, setShow] = useState<LiveShow>();
  const shown = useRef<() => unknown>(undefined);
  const tell = (m: LiveMessage) => parent.postMessage(m, "*");

  useEffect(() => {
    const hear = (e: MessageEvent) => {
      if (e.source === parent && (e.data as LiveShow)?.type === "gera:show") setShow(e.data as LiveShow);
    };
    addEventListener("message", hear);
    tell({ type: "gera:ready", scenes: Object.keys(scenes) });
    const moved = () => shown.current?.();
    addEventListener("resize", moved);
    addEventListener("scroll", moved, true);
    void document.fonts.ready.then(moved);
    return () => {
      removeEventListener("message", hear);
      removeEventListener("resize", moved);
      removeEventListener("scroll", moved, true);
    };
  }, []);

  useLayoutEffect(() => {
    // 隠されているあいだは、場所が決まらないので答えない(また出たときに、大きさが変わって答え直す)
    shown.current = () => show && innerWidth > 0 && tell({ type: "gera:shown", id: show.id, width: innerWidth, height: innerHeight, uses: collect() });
    shown.current();
  }, [show]);

  return show ? <CopyProvider value={show.copy}>{scenes[show.scene]}</CopyProvider> : null;
}
