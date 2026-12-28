// garenne のレンダラーを(要れば組み立ててから)立てる。
//   GARENNE_REPO  garenne のチェックアウト。app/Frameworks/GhosttyKit.xcframework があるもの(既定は ~/git/garenne)
//   GARENNE_REV   撮る版(既定は下の REV)
// garenne のチェックアウトは読むだけ。写しと組み立てたものは $XDG_CACHE_HOME/gera に置く。
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { rewrite } from "./rewrite.mjs";

/** 書き換えを合わせた garenne の版 */
const REV = "68331ed02b28c4d49a126657f29afaaa57cf7be8";
const here = dirname(fileURLToPath(import.meta.url));
const mine = ["Copy.swift", "Names.swift", "main.swift"];

function die(why) {
  console.error(why);
  process.exit(1);
}

function build() {
  if (process.platform !== "darwin") die("garenne の画面は SwiftUI なので、macOS でだけ撮れる");
  const repo = process.env.GARENNE_REPO || join(homedir(), "git", "garenne");
  const kit = join(repo, "app/Frameworks/GhosttyKit.xcframework");
  if (!existsSync(kit)) die(`${kit} が無い。GARENNE_REPO に、画面を組み立てられる garenne のチェックアウトを入れる`);
  // 枝の名前でも、進んだら組み立て直すように、指す先で見る
  const rev = execFileSync("git", ["-C", repo, "rev-parse", "--verify", `${process.env.GARENNE_REV || REV}^{commit}`], { encoding: "utf8" }).trim();
  const sum = createHash("sha256").update(rev).update(kit);
  for (const f of [...mine, "rewrite.mjs", "run.mjs"]) sum.update(readFileSync(join(here, f)));
  const cache = join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "gera", "garenne");
  const app = join(cache, "app");
  const stamp = join(cache, "built");
  const bin = join(app, ".build/release/Garenne");
  const want = sum.digest("hex");
  if (existsSync(bin) && existsSync(stamp) && readFileSync(stamp, "utf8") === want) return bin;

  console.error(`garenne(${rev.slice(0, 7)})の写しからレンダラーを組み立てる。初めは数分かかる`);
  // .build は残して、変わったところだけを組み立て直す
  rmSync(stamp, { force: true });
  for (const d of ["Sources", "Frameworks", "Package.swift"]) rmSync(join(app, d), { recursive: true, force: true });
  mkdirSync(join(app, "Frameworks"), { recursive: true });
  const tar = execFileSync("git", ["-C", repo, "archive", rev, "app/Sources", "app/Package.swift"], { maxBuffer: 1 << 28 });
  execFileSync("tar", ["-x", "-C", cache], { input: tar });
  symlinkSync(kit, join(app, "Frameworks/GhosttyKit.xcframework"));
  const src = join(app, "Sources/Garenne");
  rewrite(
    (f) => readFileSync(join(src, f), "utf8"),
    (f, s) => writeFileSync(join(src, f), s),
  );
  for (const f of mine) {
    if (readdirSync(src).includes(f)) die(`garenne に ${f} が増えたので、名前が重なる`);
    copyFileSync(join(here, f), join(src, f));
  }
  // Nix の環境の SDK やコンパイラでなく、Xcode のものを使う
  const env = { ...process.env };
  for (const k of ["SDKROOT", "DEVELOPER_DIR", "CC", "CXX", "LD", "NIX_CFLAGS_COMPILE", "NIX_LDFLAGS"]) delete env[k];
  execFileSync("/usr/bin/xcrun", ["swift", "build", "-c", "release", "--package-path", app], { stdio: ["ignore", 2, 2], env });
  writeFileSync(stamp, want);
  return bin;
}

let bin;
try {
  bin = build();
} catch (e) {
  die(e.message);
}
// 時刻と言葉を、どの Mac でも同じにする
const child = spawn(bin, [join(here, "../scenes"), "-AppleLocale", "ja_JP", "-AppleLanguages", "(ja)"], {
  stdio: "inherit",
  env: { ...process.env, TZ: "Asia/Tokyo" },
});
for (const s of ["SIGTERM", "SIGINT"]) process.on(s, () => child.kill());
child.on("exit", (code) => process.exit(code ?? 1));
