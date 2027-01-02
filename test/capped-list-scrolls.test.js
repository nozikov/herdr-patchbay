import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const MODS = new URL("../mods/", import.meta.url);
const OWN_CODE = (path) => path.endsWith(".js") && !/(^|\/)(test|vendor|node_modules)\//.test(path);
const SAME_ELEMENT = String.raw`(?:(?!\.child)[^;])*?`;
const CAPPED_WITH_A_BAR = new RegExp(String.raw`\.max_h\(${SAME_ELEMENT}\.overflow_y_scrollbar\(\)|\.overflow_y_scrollbar\(\)${SAME_ELEMENT}\.max_h\(`);

test("an element with a height limit scrolls by overflow_y_scroll: under overflow_y_scrollbar Herdr takes the limit for the height of the content, cuts the rest and has nothing to scroll", () => {
  const files = readdirSync(MODS, { recursive: true }).filter(OWN_CODE);
  assert.ok(files.length > 100);
  assert.deepEqual(files.filter((path) => CAPPED_WITH_A_BAR.test(readFileSync(new URL(path, MODS), "utf8"))), []);
});

test("the pattern sees the pair in both orders and not across two elements", () => {
  assert.ok(CAPPED_WITH_A_BAR.test("v_flex().max_h(9).overflow_y_scrollbar()"));
  assert.ok(CAPPED_WITH_A_BAR.test("v_flex().overflow_y_scrollbar().p(4).max_h(9 * (a + b))"));
  assert.ok(!CAPPED_WITH_A_BAR.test("div().max_h(9).child(v_flex().overflow_y_scrollbar())"));
});
