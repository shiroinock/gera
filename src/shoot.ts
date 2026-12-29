import { join } from "node:path";
import { type Edits, resolve, withEdits } from "./copy.ts";
import { draws, type Project } from "./project.ts";
import type { Shot } from "./protocol.ts";
import { Headless } from "./renderer.ts";

/** どのレンダラーで、どのシーンを、どの幅で */
export interface Target {
  renderer: string;
  scene: string;
  size: string;
}

export interface Frame extends Target, Shot {
  /** 画像のファイル(撮れなかったら無し) */
  file?: string;
  /** レンダラーの中で使った時間(ミリ秒) */
  ms?: Record<string, number>;
  /** 頼んでから答えが返るまで(ミリ秒) */
  took: number;
  error?: string;
}

export const idOf = (t: Target) => `${t.renderer}/${t.scene}/${t.size}`;

/** プロジェクトのヘッドレスのレンダラーを持ち、頼まれた画面を撮る */
export class Camera {
  readonly headless = new Map<string, Headless>();
  readonly project: Project;
  private readonly images = new Map<string, string>();
  private count = 0;

  constructor(project: Project, log?: (line: string) => void) {
    this.project = project;
    for (const r of project.config.renderers) {
      if (r.type !== "headless") continue;
      this.images.set(r.name, r.image ?? "png");
      this.headless.set(r.name, new Headless(r.command, project.dir, log && ((l) => log(`[${r.name}] ${l}`))));
    }
  }

  targets(): Target[] {
    const { renderers, scenes } = this.project.config;
    return renderers
      .filter((r) => r.type === "headless")
      .flatMap((r) => scenes.filter((s) => draws(r, s.name)).flatMap((s) => s.sizes.map((z) => ({ renderer: r.name, scene: s.name, size: z.name }))));
  }

  /** 保存してある文言の、呼び名を埋めた文 */
  async texts(edits?: Edits) {
    return resolve(withEdits((await this.project.read()).copy, edits));
  }

  /** `copy`(呼び名を埋めた文)で撮り、撮れたものから順に返す。`stopped` が真になったら、残りは撮らない */
  async *shoot(copy: Record<string, string>, targets: Target[], dir: string, stopped: () => boolean = () => false): AsyncGenerator<Frame> {
    for (const t of targets) {
      if (stopped()) return;
      const size = this.project.config.scenes.find((s) => s.name === t.scene)?.sizes.find((z) => z.name === t.size);
      const r = this.headless.get(t.renderer);
      if (!size || !r) throw new Error(`「${idOf(t)}」は、gera.json に無い`);
      const { width, height } = size;
      const at = performance.now();
      const file = join(dir, `${t.renderer}-${t.scene}-${width}x${height}-${++this.count}.${this.images.get(t.renderer)}`);
      try {
        const got = await r.render({ scene: t.scene, width, height, copy, out: file });
        yield { ...t, width: got.width, height: got.height, uses: got.uses, ms: got.ms, file, took: performance.now() - at };
      } catch (e) {
        yield { ...t, width, height, uses: [], took: performance.now() - at, error: (e as Error).message };
      }
    }
  }

  stop() {
    for (const r of this.headless.values()) r.stop();
  }
}
