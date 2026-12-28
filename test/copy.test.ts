import assert from "node:assert/strict";
import { test } from "node:test";
import { asCopy, changedKeys, check, type Copy, parse, resolve, withEdits } from "../src/copy.ts";

const copy: Copy = {
  gera: 1,
  terms: { desk: { text: "窓口" }, lead: { text: "リード" } },
  messages: {
    a: { text: "{@desk}が{who}に{{渡す}}", where: "", when: "", args: { who: { note: "相手" } } },
    b: { text: "{@lead}", where: "", when: "" },
    c: { text: "そのまま", where: "", when: "" },
  },
};

test("文を、地の文・呼び名・差し込む値に分ける", () => {
  assert.deepEqual(parse("{@desk}に{n} 件{{}}"), [{ term: "desk" }, { text: "に" }, { arg: "n" }, { text: " 件{}" }]);
  for (const s of ["{", "a}", "{a b}", "{}", "{@}"]) assert.throws(() => parse(s), s);
});

test("呼び名を埋め、差し込む値と波かっこは残す", () => {
  assert.equal(resolve(copy).a, "窓口が{who}に{{渡す}}");
  // 呼び名に波かっこがあっても、差し込む値と取り違えない
  const odd = resolve(withEdits(copy, { terms: { desk: "{who}" } })).a!;
  assert.deepEqual(parse(odd), [{ text: "{who}が" }, { arg: "who" }, { text: "に{渡す}" }]);
});

test("呼び名を変えると、引いている文だけが変わる", () => {
  assert.deepEqual(changedKeys(copy, withEdits(copy, { terms: { lead: "まとめ役" } })), ["b"]);
  assert.deepEqual(changedKeys(copy, withEdits(copy, { messages: { c: "そのまま" } })), []);
});

test("食い違いを見つける", () => {
  assert.deepEqual(check(copy), []);
  const bad = withEdits(copy, { messages: { a: "{@none}と{m}", b: "{" } });
  assert.deepEqual(check(bad), [
    "a:呼び名「none」が無い",
    "a:差し込む値「m」の説明が無い",
    "a:差し込む値「who」が文に無い",
    "b:「{」が閉じていない(そのまま出すなら「{{」)",
    "呼び名「desk」は、どの文からも引かれていない",
    "呼び名「lead」は、どの文からも引かれていない",
  ]);
  assert.throws(() => resolve(bad), /a:呼び名「none」が無い/);
});

test("形の違う JSON を断る", () => {
  assert.throws(() => asCopy([]), /オブジェクトでない/);
  assert.throws(() => asCopy({ gera: 2 }), /版/);
  assert.throws(() => asCopy({ gera: 1, terms: {}, messages: { a: { text: "x", where: "x" } } }), /a の when/);
});
