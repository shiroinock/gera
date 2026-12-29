// アプリとレンダラーのやり取り。形は docs/renderer.md

/**
 * 文が全部は見えていないか。true は見切れ(枠からはみ出し、途中で途切れた)、"ellipsis" は省略(「…」で省かれた)。
 * わざと省くこともあるので、分けて見せる
 */
export type Cut = boolean | "ellipsis";

/** 2つを合わせる。見切れのほうが重い */
export const worse = (a: Cut | undefined, b: Cut | undefined): Cut => a === true || b === true || a || b || false;

/** 画像の中の場所(画面の点。左上が 0,0) */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  /** この場所の文が、見切れたか、省略された */
  cut?: Cut;
  /** 前の場所の続き(行が分かれたときの、2行目から) */
  more?: boolean;
  /** その場所に出した、差し込む値まで埋めた文(行が分かれたら、はじめの行に全文)。撮り直すまでの仮の描き替えに使う */
  text?: string;
}

/** 1つのキーの文が、どこに出たか */
export interface Use {
  key: string;
  /** 行ごと。空なら、使ってはいるが場所が分からない(ポインタを置いたときの説明など) */
  boxes: Box[];
  /** 見切れ・省略が1つでもある(まるごと省かれて、場所が無いものも)。両方あれば、見切れ */
  cut: Cut;
}

export interface Shot {
  width: number;
  height: number;
  uses: Use[];
}

/** ヘッドレスの型:標準入力に1行1件で届く頼み */
export interface RenderRequest {
  id: number;
  scene: string;
  width: number;
  height: number;
  /** 呼び名を埋めた文(キーごと) */
  copy: Record<string, string>;
  /** 画像(PNG)を書く先 */
  out: string;
}

/** ヘッドレスの型:標準出力に1行1件で返す答え */
export type RenderReply = ({ id: number } & Shot & { ms?: Record<string, number> }) | { id: number; error: string };

/** レンダラーが描けるようになったら、最初に1行だけ出す */
export interface Ready {
  gera: 1;
  scenes: string[];
}

/** リアルタイムの型:アプリから、動いている画面へ(postMessage) */
export interface LiveShow {
  type: "gera:show";
  id: number;
  scene: string;
  copy: Record<string, string>;
}

/** リアルタイムの型:動いている画面から、アプリへ */
export type LiveMessage = { type: "gera:ready"; scenes: string[] } | ({ type: "gera:shown"; id: number; picture?: string } & Shot);
//  picture:いまの画面を写した、1つで完結する SVG。縮めて並べるときに、動いている画面の代わりに使う

/** 端が画像の外に出たら見切れとみなす、ゆとり(点) */
const SLACK = 1;

/**
 * 横にはみ出したものも、見切れとみなす(レンダラーは、中の枠で起きたことだけを答えればよい)。
 * 縦に画像の外へ出たものは、スクロールすれば読めるので、場所から外すだけにする
 */
export function settle<T extends Shot>(shot: T): T {
  const uses = shot.uses.map((u) => {
    const boxes = u.boxes
      .filter((b) => b.y < shot.height && b.y + b.h > 0)
      .map((b) => ({ ...b, cut: worse(b.cut, b.x < -SLACK || b.x + b.w > shot.width + SLACK) }));
    return { ...u, boxes, cut: boxes.reduce<Cut>((a, b) => worse(a, b.cut), u.boxes.some((b) => b.cut) ? false : u.cut) };
  });
  return { ...shot, uses };
}
