// React で描く画面を、gera の「リアルタイムの型」につなぐ(やり取りの形は docs/renderer.md)。
//   <Say k="inbox.from" args={{ task, who: <Say k="role.lead" /> }} />
import { createContext, Fragment, type ReactNode, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { parse } from "../../src/copy.ts";
import { type Box, type Cut, type LiveMessage, type LiveShow, type Use, worse } from "../../src/protocol.ts";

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

/** 見切れた(overflow: hidden)か、省略された(text-overflow・line-clamp)文か。文の場所が、はみ出しを隠す親の外に出ているかで見る */
function isCut(el: Element): Cut {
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
    if (across && hides(s.overflowX) && rects.some((r) => r.left < box.left - 1 || r.right > box.right + 1)) return s.textOverflow.includes("ellipsis") ? "ellipsis" : true;
    // 行の高さのゆとりは、はみ出しに数えない
    if (down && hides(s.overflowY) && rects.some((r) => r.top + r.height / 2 > box.bottom || r.top + r.height / 2 < box.top)) return s.webkitLineClamp && s.webkitLineClamp !== "none" ? "ellipsis" : true;
  }
  return false;
}

type Rect = { x: number; y: number; w: number; h: number };

/** はみ出しを隠す親(スクロールする親も)で切り取った、見えている所。無ければ undefined */
function seen(el: Element, r: DOMRect): Rect | undefined {
  let [left, top, right, bottom] = [r.left, r.top, r.right, r.bottom];
  for (let e = el.parentElement; e && e !== document.documentElement; e = e.parentElement) {
    const s = getComputedStyle(e);
    if (s.display === "inline" || (s.overflowX === "visible" && s.overflowY === "visible")) continue;
    const box = e.getBoundingClientRect();
    if (s.overflowX !== "visible") [left, right] = [Math.max(left, box.left), Math.min(right, box.right)];
    if (s.overflowY !== "visible") [top, bottom] = [Math.max(top, box.top), Math.min(bottom, box.bottom)];
  }
  return right > left && bottom > top ? { x: left, y: top, w: right - left, h: bottom - top } : undefined;
}

/** 上に重なったもの(開いたメニューなど)で隠れているか。透ける幕の下は、読めるので隠れていない */
function covered(el: Element, r: Rect): boolean {
  for (const e of document.elementsFromPoint(r.x + r.w / 2, r.y + r.h / 2)) {
    if (e === el || el.contains(e) || e.contains(el)) return false;
    // rgb(…) は塗りつぶし、rgba(…) は透ける
    if (getComputedStyle(e).backgroundColor.startsWith("rgb(")) return true;
  }
  return false;
}

/**
 * いま出ている文を、全部集める。触ると出る説明のように、この場面では見えていない文は、
 * それを持つ要素に `data-gera-hidden={キー}` を付けておくと、場所の無い文として答える
 */
export function collect(): Use[] {
  const uses = new Map<string, Use>();
  const add = (el: Element, key: string, rects: Iterable<DOMRect>, cut: Cut) => {
    const u = uses.get(key) ?? { key, boxes: [] as Box[], cut: false as Cut };
    let more = false;
    for (const r of rects) {
      const box = r.width && r.height ? seen(el, r) : undefined;
      if (!box || covered(el, box)) continue;
      u.boxes.push({ ...box, cut, ...(more && { more }) });
      more = true;
    }
    u.cut = worse(u.cut, cut);
    uses.set(key, u);
  };
  for (const el of document.querySelectorAll<HTMLElement>("[data-gera]")) add(el, el.dataset.gera!, el.getClientRects(), isCut(el));
  for (const el of document.querySelectorAll<HTMLElement>("[data-gera-attr]")) {
    add(el, el.dataset.geraAttr!, [el.getBoundingClientRect()], el instanceof HTMLInputElement && !el.value && el.scrollWidth > el.clientWidth + 1 && (getComputedStyle(el).textOverflow.includes("ellipsis") ? "ellipsis" : true));
  }
  for (const el of document.querySelectorAll<HTMLElement>("[data-gera-hidden]")) add(el, el.dataset.geraHidden!, [], false);
  return [...uses.values()];
}

/**
 * いまの画面を、1つで完結する SVG に写す。縮めてたくさん並べても、動いている画面ほど重くない。
 * 絵や、よそのスタイルのように、文字の並びに写しきれないものがあれば undefined(gera は、動いている画面をそのまま並べる)
 */
export function picture(): string | undefined {
  if (document.querySelector("img, picture, video, canvas, iframe, object, embed")) return;
  let css: string;
  try {
    css = [...document.styleSheets].flatMap((s) => [...s.cssRules].map((r) => r.cssText)).join("\n");
  } catch {
    return;
  }
  // 絵や字のファイルは、SVG の中からは読めない
  if (/url\((?!["']?(data:|#))/.test(css) || css.includes("@font-face")) return;
  const page = document.documentElement.cloneNode(false) as HTMLElement;
  const body = document.body.cloneNode(true) as HTMLElement;
  for (const s of body.querySelectorAll("script, style")) s.remove();
  // 打った中身と、送った位置は、写しに付いてこない
  const now = document.body.querySelectorAll<HTMLInputElement>("input");
  body.querySelectorAll("input").forEach((e, i) => e.setAttribute("value", now[i]!.value));
  const style = document.createElement("style");
  style.textContent = css;
  page.append(style, body);
  const [w, h] = [innerWidth, innerHeight];
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><foreignObject width="${w}" height="${h}">${new XMLSerializer().serializeToString(page)}</foreignObject></svg>`;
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
    shown.current = () => show && innerWidth > 0 && tell({ type: "gera:shown", id: show.id, width: innerWidth, height: innerHeight, uses: collect(), picture: picture() });
    shown.current();
  }, [show]);

  return show ? <CopyProvider value={show.copy}>{scenes[show.scene]}</CopyProvider> : null;
}
