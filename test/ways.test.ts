import assert from "node:assert/strict";
import { test } from "node:test";
import { ways } from "../web/ways.ts";

const room = { w: 1000, h: 700 };

test("見えている所は指さず、外にある所を、その向きの端で指す", () => {
  const got = ways([{ x: 500, y: 300, it: "中" }, { x: 5000, y: 313, it: "右" }, { x: 500, y: -900, it: "上" }], room);
  assert.deepEqual(got.map((w) => w.to), [["上"], ["右"]]);
  const [up, right] = got;
  assert.ok(up!.y < 60 && Math.abs(up!.turn + Math.PI / 2) < 0.1);
  assert.ok(right!.x > 940 && Math.abs(right!.turn) < 0.1);
});

test("近いしるしは1つにまとめ、近い所を先にする", () => {
  const got = ways([{ x: 9000, y: 330, it: "遠い" }, { x: 1200, y: 320, it: "近い" }], room);
  assert.deepEqual(got.map((w) => w.to), [["近い", "遠い"]]);
});

test("ミニマップの下には置かない", () => {
  const got = ways([{ x: 3000, y: 1900, it: "右下" }, { x: 5000, y: 1500, it: "右" }, { x: 1500, y: 5000, it: "下" }], room, { w: 300, h: 240 });
  assert.ok(got.length > 0);
  for (const w of got) assert.ok(w.x <= room.w - 300 || w.y <= room.h - 240, JSON.stringify(w));
});
