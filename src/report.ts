import type { Copy } from "./copy.ts";
import type { Config } from "./project.ts";
import type { Frame } from "./shoot.ts";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** 撮った画像を並べた、1枚の HTML(見切れと省略に印を付ける) */
export function report(config: Config, copy: Copy, frames: Frame[]): string {
  const figure = (f: Frame) => {
    const pct = (n: number, of: number) => `${((n / of) * 100).toFixed(2)}%`;
    const cuts = f.uses.filter((u) => u.cut);
    const marks = cuts.flatMap((u) =>
      u.boxes.filter((b) => b.cut).map((b) => `<i${b.cut === true ? "" : ' class="short"'} title="${esc(u.key)}" style="left:${pct(b.x, f.width)};top:${pct(b.y, f.height)};width:${pct(b.w, f.width)};height:${pct(b.h, f.height)}"></i>`),
    );
    const list = cuts.map((u) => `<li${u.cut === true ? "" : ' class="short"'}>${u.cut === true ? "見切れ" : "省略"}:${esc(copy.messages[u.key]?.text ?? u.key)} <code>${esc(u.key)}</code></li>`);
    return `<figure style="width:${f.width}px"><figcaption>${esc(f.size)}(${f.width})· ${esc(f.renderer)}</figcaption>${
      f.file ? `<div><img src="${esc(encodeURI(f.file))}" alt="">${marks.join("")}</div>` : `<pre>${esc(f.error ?? "")}</pre>`
    }<ul>${list.join("")}</ul></figure>`;
  };
  return `<!doctype html>
<html lang="ja"><meta charset="utf-8"><title>${esc(config.name)} の画面</title>
<style>
body{font:14px/1.6 system-ui;margin:24px;background:#f4f4f1;color:#222}section{display:flex;flex-wrap:wrap;gap:24px;align-items:flex-start}
figure{margin:0}figure div{position:relative;overflow:hidden}img{width:100%;display:block;border:1px solid #0002}
i{position:absolute;outline:2px solid #d9381e;background:#d9381e33}i.short{outline-color:#b98900;background:#b9890033}ul{padding-left:1.2em;color:#b02a12}li.short{color:#7a5600}code{color:#666}
</style>
<h1>${esc(config.name)}</h1>
${config.scenes.filter((s) => frames.some((f) => f.scene === s.name)).map((s) => `<h2>${esc(s.title)}</h2><section>${frames.filter((f) => f.scene === s.name).map(figure).join("")}</section>`).join("\n")}
</html>
`;
}
