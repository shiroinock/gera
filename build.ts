// アプリ(dist/)と、React の見本(examples/garenne/react/dist/)を組み立てる
import { cp, mkdir, rm } from "node:fs/promises";
import { build } from "esbuild";

const web = { bundle: true, minify: true, jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' }, target: "es2022" } as const;
const sample = "examples/garenne/react";

for (const d of ["dist", `${sample}/dist`]) await rm(d, { recursive: true, force: true });
await mkdir("dist/web", { recursive: true });
await mkdir(`${sample}/dist`, { recursive: true });
await Promise.all([
  build({ entryPoints: ["src/cli.ts"], outfile: "dist/gera.js", bundle: true, platform: "node", format: "esm", target: "node22" }),
  build({ ...web, entryPoints: ["web/main.tsx"], outfile: "dist/web/app.js" }),
  build({ ...web, entryPoints: [`${sample}/app.tsx`], outfile: `${sample}/dist/app.js` }),
  cp("web/index.html", "dist/web/index.html"),
  cp("web/app.css", "dist/web/app.css"),
  cp(`${sample}/index.html`, `${sample}/dist/index.html`),
  cp(`${sample}/app.css`, `${sample}/dist/app.css`),
]);
