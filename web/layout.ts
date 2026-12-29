// 場面を、キャンバスのどこに置くか。画面の大きさでは変えない(場所を覚えられるように)
import type { Scene, Size, Step } from "../src/project.ts";
import type { ProjectView } from "../src/server.ts";

export interface Rect { x: number; y: number; w: number; h: number }

/** キャンバスに置いた1枚 */
export interface Frame extends Rect {
  /** `レンダラー/シーン/大きさ` */
  id: string;
  renderer: string;
  scene: Scene;
  size: Size;
  /** ユースケースの何番目の操作か(1 から)。重ねた画面と、どのユースケースにも無い場面には無い */
  step?: Step & { n: number };
  /** 打ち替える前の絵を置く所 */
  old?: Rect;
}

/** 1つのユースケースの場面を、左から右へ並べた帯 */
export interface Lane extends Rect {
  title: string;
  about: string;
  frames: Frame[];
}

export interface Plan extends Rect { lanes: Lane[]; frames: Frame[] }

/** 帯の題・1枚ごとの題のための場所と、間 */
export const HEAD = 150;
export const CAPTION = 84;
const GAP = 110;
const LANE = 420;
/** 全体の縦横の比を、この近くにする */
const ASPECT = 1.6;

type Project = Pick<ProjectView, "scenes" | "usecases" | "headless" | "live">;

/** `pairs` なら、打ち替える前の絵を置く所を左に取る */
export function layout(p: Project, pairs = false): Plan {
  const by = new Map(p.scenes.map((s) => [s.name, s]));
  const renderers = [...p.headless, ...p.live];
  const placed = new Set<string>();

  const lane = (title: string, about: string, steps: { scene: Scene; step?: Frame["step"] }[]): Lane => {
    const frames: Frame[] = [];
    let x = 0;
    let bottom = HEAD;
    for (const { scene, step } of steps) {
      let right = x;
      let y = HEAD;
      // 開いた状態の画面は、開く前の画面の下に
      const overs = p.scenes.filter((s) => s.over === scene.name && !placed.has(s.name));
      for (const s of [scene, ...overs]) {
        placed.add(s.name);
        let at = x;
        let low = y;
        for (const r of renderers) {
          if (!r.scenes.includes(s.name)) continue;
          for (const size of s.sizes) {
            const top = y + CAPTION;
            const old = pairs ? { x: at, y: top, w: size.width, h: size.height } : undefined;
            if (old) at += size.width + 20;
            frames.push({ id: `${r.name}/${s.name}/${size.name}`, renderer: r.name, scene: s, size, x: at, y: top, w: size.width, h: size.height, old, ...(s === scene && step && { step }) });
            at += size.width + GAP;
            low = Math.max(low, top + size.height + GAP / 2);
          }
        }
        right = Math.max(right, at);
        y = low;
      }
      x = right;
      bottom = Math.max(bottom, y);
    }
    return { title, about, frames, x: 0, y: 0, w: Math.max(0, x - GAP), h: bottom };
  };

  const lanes: Lane[] = [];
  for (const u of p.usecases) {
    // 同じ場面を2度通るときは、はじめの所にだけ置く(同じ絵が2つあると、出ている場所の数が増えて見える)
    const steps = u.steps.map((s, i) => ({ scene: by.get(s.scene)!, step: { ...s, n: i + 1 } })).filter((s) => !placed.has(s.scene.name) && placed.add(s.scene.name));
    lanes.push(lane(u.title, u.about, steps));
  }
  const loose = p.scenes.filter((s) => !placed.has(s.name) && !s.over);
  // 重ねた画面は、土台と一緒に置いたので残らない(土台がどのユースケースにも無くても、ここで一緒に置く)
  if (loose.length) lanes.push(lane(p.usecases.length ? "部品だけの場面" : "場面", p.usecases.length ? "どのユースケースにも入っていない場面" : "", loose.map((scene) => ({ scene }))));

  const shown = lanes.filter((l) => l.frames.length);
  // 帯を何本ずつ横に並べると、全体を見たときにいちばん大きく見えるか
  const fits = shown.map((_, i) => arrange(shown, i + 1)).map((s) => ({ s, off: Math.abs(Math.log(s.w / s.h / ASPECT)) }));
  const best = fits.reduce((a, b) => (b.off < a.off ? b : a), fits[0] ?? { s: { lanes: [], w: 1, h: 1 }, off: 0 }).s;
  return { x: 0, y: 0, w: best.w, h: best.h, lanes: best.lanes, frames: best.lanes.flatMap((l) => l.frames) };
}

function arrange(lanes: Lane[], columns: number) {
  const wide = Array.from({ length: columns }, (_, c) => Math.max(0, ...lanes.filter((_, i) => i % columns === c).map((l) => l.w)));
  const out: Lane[] = [];
  let y = 0;
  for (let i = 0; i < lanes.length; i += columns) {
    const row = lanes.slice(i, i + columns);
    row.forEach((l, c) => {
      const x = wide.slice(0, c).reduce((a, w) => a + w + LANE, 0);
      const move = <T extends Rect>(r: T): T => ({ ...r, x: r.x + x, y: r.y + y });
      out.push({ ...move(l), frames: l.frames.map((f) => ({ ...move(f), old: f.old && move(f.old) })) });
    });
    y += Math.max(...row.map((l) => l.h)) + LANE;
  }
  return { lanes: out, w: wide.reduce((a, w) => a + w + LANE, -LANE), h: y - LANE };
}
