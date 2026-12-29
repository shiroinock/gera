import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Project } from "../src/project.ts";
import type { Shot } from "../src/protocol.ts";
import { Camera, idOf } from "../src/shoot.ts";
import { layout } from "../web/layout.ts";
import { refill } from "../web/patch.ts";
import { find, placeAt, placesOf } from "../web/places.ts";
import { between, fit, zoom } from "../web/view.ts";

const examples = join(import.meta.dirname, "../examples");
const size = [{ name: "窓", width: 100, height: 60 }];
const scene = (name: string, over?: string) => ({ name, title: name, sizes: size, ...(over && { over }) });

test("ユースケースは操作の順に左から右へ、開いた状態は土台の下に、残りは最後の帯に置く", () => {
  const plan = layout({
    scenes: [scene("b"), scene("a"), scene("a-menu", "a"), scene("part")],
    usecases: [{ name: "u", title: "題", about: "説明", steps: [{ scene: "a", do: "押す" }, { scene: "b" }, { scene: "a" }] }],
    headless: [{ name: "r", scenes: ["a", "a-menu", "b", "part"] }, { name: "s", scenes: ["part"] }],
    live: [],
  });
  const at = (id: string) => plan.frames.find((f) => f.id === id)!;
  assert.deepEqual(plan.lanes.map((l) => l.frames.map((f) => f.id)), [["r/a/窓", "r/a-menu/窓", "r/b/窓"], ["r/part/窓", "s/part/窓"]]);
  assert.ok(at("r/b/窓").x > at("r/a/窓").x && at("r/b/窓").y === at("r/a/窓").y);
  assert.ok(at("r/a-menu/窓").x === at("r/a/窓").x && at("r/a-menu/窓").y > at("r/a/窓").y);
  assert.deepEqual([at("r/a/窓").step?.n, at("r/a-menu/窓").step], [1, undefined]);
});

for (const name of ["garenne", "mock"]) {
  test(`${name} の例の場面が、前と並べたときも重ならない`, async () => {
    const { scenes, usecases = [], renderers } = (await Project.open(join(examples, name))).config;
    const all = renderers.map((r) => ({ name: r.name, scenes: r.scenes ?? scenes.map((s) => s.name) }));
    for (const pairs of [false, true]) {
      const plan = layout({ scenes, usecases, headless: all, live: [] }, pairs);
      const rects = plan.frames.flatMap((f) => (f.old ? [f, f.old] : [f]));
      assert.equal(plan.frames.length, all.reduce((n, r) => n + scenes.filter((s) => r.scenes.includes(s.name)).reduce((m, s) => m + s.sizes.length, 0), 0));
      for (const [i, a] of rects.entries()) {
        assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= plan.w && a.y + a.h <= plan.h);
        for (const b of rects.slice(i + 1)) assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);
      }
    }
  });
}

test("行が分かれた文は1か所と数え、重なっていれば小さいほうを選ぶ", () => {
  const shot: Shot = { width: 100, height: 100, uses: [
    { key: "long", boxes: [{ x: 0, y: 0, w: 90, h: 10 }, { x: 0, y: 10, w: 30, h: 10, more: true, cut: true }, { x: 0, y: 50, w: 90, h: 10 }], cut: true },
    { key: "inner", boxes: [{ x: 40, y: 0, w: 20, h: 10 }], cut: false },
    { key: "help", boxes: [], cut: false },
  ] };
  const places = placesOf("f", shot);
  assert.deepEqual(places.map((p) => [p.key, p.n, p.boxes.length, p.cut]), [["long", 0, 2, true], ["inner", 0, 1, false], ["long", 1, 1, false]]);
  assert.equal(placeAt(places, 50, 5)?.key, "inner");
  assert.equal(placeAt(places, 10, 15)?.n, 0);
  assert.equal(placeAt(places, 60, 15), undefined);
  const found = find({ f: shot });
  assert.equal(found.get("long")!.places, 2);
  assert.deepEqual([found.get("help")!.places, found.get("help")!.hidden.size], [0, 1]);
});

test("仮の描き替えは、出ていた値を引き継ぐ", () => {
  assert.equal(refill("「{task}」の{who}", "「検索(仮)」のリード", "{who}:{task}"), "リード:検索(仮)");
  const m = { text: "", where: "", when: "", args: { n: { note: "件数", example: "3" } } };
  assert.equal(refill("{n} 件", undefined, "全部で {n} 件"), "全部で … 件");
  assert.equal(refill("{n} 件", undefined, "全部で {n} 件", m), "全部で 3 件");
});

test("拡大しても、指した点は動かない", () => {
  const room = { w: 800, h: 600 };
  const a = { x: 10, y: 20, s: 0.5 };
  const b = zoom(a, 2, 300, 200);
  assert.deepEqual([b.x + 300 / b.s, b.y + 200 / b.s], [a.x + 300 / a.s, a.y + 200 / a.s]);
  const c = fit({ x: 0, y: 0, w: 4000, h: 100 }, room, 0);
  assert.equal(c.s, 0.2);
  assert.deepEqual(between(a, c, room, 1), c);
  assert.ok(Math.abs(between(a, c, room, 0).x - a.x) < 1e-6);
});

test("レンダラーには、描けるシーンだけを頼む", async () => {
  const camera = new Camera(await Project.open(join(examples, "garenne")));
  assert.deepEqual([...new Set(camera.targets().map((t) => t.scene))], ["inbox", "switcher", "tickets"]);
  assert.ok(camera.targets().every((t) => idOf(t).startsWith("swiftui/")));
});

test("gera.json の、つながらないユースケースと重ね先を断る", async () => {
  const dir = await mkdtemp(join(tmpdir(), "gera-config-"));
  const base = { name: "x", copy: "c.json", scenes: [scene("a"), scene("m", "a")], renderers: [{ name: "r", type: "live", files: "." }] };
  const open = async (over: object) => {
    await writeFile(join(dir, "gera.json"), JSON.stringify({ ...base, ...over }));
    return Project.open(dir);
  };
  const u = { name: "u", title: "題", about: "説明", steps: [{ scene: "a" }] };
  try {
    await open({ usecases: [u] });
    await assert.rejects(open({ usecases: [{ ...u, steps: [{ scene: "none" }] }] }), /シーン「none」が無い/);
    await assert.rejects(open({ usecases: [{ ...u, about: "" }] }), /1行の説明/);
    await assert.rejects(open({ usecases: [u, u] }), /同じ名前のユースケース/);
    await assert.rejects(open({ scenes: [scene("a"), scene("m", "none")] }), /重ねる先/);
    await assert.rejects(open({ scenes: [scene("a"), scene("m", "a"), scene("n", "m")] }), /上には重ねられない/);
    await assert.rejects(open({ renderers: [{ name: "r", type: "live", files: ".", scenes: ["none"] }] }), /シーン「none」が無い/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
