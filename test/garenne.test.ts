import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { check } from "../src/copy.ts";
import { Project } from "../src/project.ts";

const dir = join(import.meta.dirname, "../examples/garenne");

test("garenne の例の文言に食い違いが無く、引いているキーが全部ある", async () => {
  const { copy } = await (await Project.open(dir)).read();
  assert.deepEqual(check(copy), []);
  const react = (await readdir(join(dir, "react"))).filter((f) => f.endsWith(".tsx"));
  const files = [...react.map((f) => `react/${f}`), ...(await readdir(join(dir, "swiftui"))).map((f) => `swiftui/${f}`)];
  const src = (await Promise.all(files.map((f) => readFile(join(dir, f), "utf8")))).join("\n");
  const known = new Set(Object.keys(copy.messages));
  const used = new Set([...src.matchAll(/"((?:role|writer|action|inbox|notice|switcher|flow|session|activity|board|ticket)\.[A-Za-z.]+[A-Za-z])"/g)].map((m) => m[1]!));
  assert.deepEqual([...used].filter((k) => !known.has(k)), []);
  // 組み立てて引くもの(役・状態・優先度)と、作り物のデータから引くもののほかに、使っていないキーが無い
  const made = /^(role|writer|ticket\.state|ticket\.priority)\./;
  assert.deepEqual([...known].filter((k) => !used.has(k) && !made.test(k)), []);
});
