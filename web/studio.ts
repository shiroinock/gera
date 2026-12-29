// 動いている画面(リアルタイムの型)を、裏の1枚の iframe で順に開き、場所と写しをもらう。
// 場面の数だけ iframe を並べると重いので、並べるのは写しのほうにする
import { type LiveMessage, type LiveShow, type Shot, settle } from "../src/protocol.ts";
import type { ProjectView } from "../src/server.ts";

/** 1枚を待つ時間(ミリ秒) */
const PATIENCE = 10_000;

export type Copied = Shot & { picture?: string };

export class Studio {
  private readonly frame = document.createElement("iframe");
  private ready!: Promise<void>;
  private open!: () => void;
  private next = 1;
  private heard?: (m: LiveMessage) => void;
  private readonly hear: (e: MessageEvent) => void;

  /** `again` は、画面が読み直されたとき(開発用のサーバーで、コードを変えたときなど) */
  constructor(live: ProjectView["live"][number], again: () => void) {
    this.ready = new Promise((ok) => (this.open = ok));
    let opened = false;
    this.hear = (e) => {
      if (e.source !== this.frame.contentWindow) return;
      const m = e.data as LiveMessage;
      if (m?.type === "gera:ready") {
        this.open();
        if (opened) again();
        opened = true;
      } else if (m?.type === "gera:shown") this.heard?.(m);
    };
    addEventListener("message", this.hear);
    // gera が出すものは、gera の画面には触れない別の場所として動かす
    if (live.sandboxed) this.frame.setAttribute("sandbox", "allow-scripts");
    this.frame.className = "studio";
    this.frame.title = `${live.name}(裏で開く画面)`;
    this.frame.tabIndex = -1;
    this.frame.setAttribute("aria-hidden", "true");
    this.frame.src = live.src;
    document.body.append(this.frame);
  }

  /** 1枚ずつ頼む(前の答えを待ってから次を頼む) */
  async shoot(scene: string, width: number, height: number, copy: Record<string, string>, stop: AbortSignal): Promise<Copied> {
    return new Promise((ok, no) => {
      const id = this.next++;
      const end = () => {
        clearTimeout(timer);
        stop.removeEventListener("abort", quit);
        if (this.heard === heard) this.heard = undefined;
      };
      const quit = () => {
        end();
        no(new Error("やめた"));
      };
      const timer = setTimeout(() => {
        end();
        no(new Error(`動いている画面が ${PATIENCE / 1000} 秒答えない`));
      }, PATIENCE);
      const heard = (m: LiveMessage) => {
        // 大きさを変えた直後は、前の大きさのまま答えることがある
        if (m.type !== "gera:shown" || m.id !== id || m.width !== width || m.height !== height) return;
        end();
        ok({ ...settle({ width, height, uses: m.uses }), picture: typeof m.picture === "string" ? m.picture : undefined });
      };
      stop.addEventListener("abort", quit);
      void this.ready.then(() => {
        if (stop.aborted) return;
        this.heard = heard;
        this.frame.style.width = `${width}px`;
        this.frame.style.height = `${height}px`;
        this.frame.contentWindow?.postMessage({ type: "gera:show", id, scene, copy } satisfies LiveShow, "*");
      });
    });
  }

  close() {
    removeEventListener("message", this.hear);
    this.frame.remove();
  }
}
