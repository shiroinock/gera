import { createHash } from "node:crypto";
import { readFile, realpath, rename, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { asCopy, type Copy, format } from "./copy.ts";

export interface Size {
  name: string;
  width: number;
  height: number;
}

export interface Scene {
  name: string;
  title: string;
  sizes: Size[];
}

export type RendererConfig =
  | { name: string; type: "headless"; command: string[] }
  /** `url` は動いている画面。`files` なら、そのフォルダの index.html を gera が出す */
  | { name: string; type: "live"; url?: string; files?: string };

export interface Config {
  name: string;
  copy: string;
  scenes: Scene[];
  renderers: RendererConfig[];
}

export class Conflict extends Error {}

const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

export class Project {
  readonly dir: string;
  readonly config: Config;
  private saving: Promise<unknown> = Promise.resolve();

  constructor(dir: string, config: Config) {
    this.dir = dir;
    this.config = config;
  }

  static async open(path: string): Promise<Project> {
    const file = resolve(path.endsWith(".json") ? path : join(path, "gera.json"));
    const c = JSON.parse(await readFile(file, "utf8")) as Config;
    for (const k of ["name", "copy", "scenes", "renderers"] as const) if (!c[k]) throw new Error(`${file}:${k} が無い`);
    const names = c.renderers.map((r) => r.name);
    // 画像のファイル名と URL に入る
    for (const list of [names, c.scenes.map((s) => s.name)]) {
      for (const n of list) if (!/^[A-Za-z0-9_-]+$/.test(n)) throw new Error(`${file}:レンダラーとシーンの名前は、英数字・-・_ だけにする(「${n}」)`);
      if (new Set(list).size !== list.length) throw new Error(`${file}:同じ名前のレンダラーかシーンがある`);
    }
    for (const r of c.renderers) {
      if (r.type === "headless" ? !r.command?.length : !r.url && !r.files) throw new Error(`${file}:レンダラー「${r.name}」の立て方が無い`);
    }
    return new Project(dirname(file), c);
  }

  private get copyFile() {
    return resolve(this.dir, this.config.copy);
  }

  /** 文言と、その版(保存するときに、ほかで変わっていないかを見る) */
  async read(): Promise<{ copy: Copy; version: string }> {
    const s = await readFile(this.copyFile, "utf8");
    return { copy: asCopy(JSON.parse(s)), version: hash(s) };
  }

  /** `version` を読んだあとにほかで変わっていれば、書かずに投げる */
  save(copy: Copy, version: string): Promise<string> {
    // 版を確かめてから書き終わるまでに、ほかの保存を挟まない
    const mine = this.saving.then(() => this.write(copy, version));
    this.saving = mine.catch(() => {});
    return mine;
  }

  private async write(copy: Copy, version: string): Promise<string> {
    if ((await this.read()).version !== version) throw new Conflict("文言の JSON が、ほかで書き換えられた。読み直してから保存する");
    const s = format(copy);
    // リンクなら、指す先を書き換える
    const file = await realpath(this.copyFile);
    const tmp = `${file}.gera-tmp`;
    await writeFile(tmp, s);
    await rename(tmp, file);
    return hash(s);
  }
}
