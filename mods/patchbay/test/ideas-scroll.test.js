import { test } from "node:test";
import assert from "node:assert/strict";
import { state } from "./stubs/ui.mjs";
import { NOW, mkcx, popup, key, rerender, registerFileHooks, data } from "./ideas-window-kit.mjs";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

registerFileHooks();

const many = (n) => Array.from({ length: n }, (_, i) => ({ id: `n${i}`, title: `Idea ${i}`, body: "", projectId: null, session: null, at: NOW - i * 1000 }));
const keep = (ideas) => writeFileSync(join(data, "ideas.json"), JSON.stringify({ version: 1, ideas }));

async function openWith(ideas) {
  keep(ideas);
  const v = await popup(), shown = [];
  v.iw.scroll = { scroll_to_item: (i) => shown.push(i), release() {} };
  return { v, shown };
}

test("a click, editing and the project list bring the chosen idea into view, not only the arrows", async () => {
  const { v, shown } = await openWith(many(5));
  state.clicks["pb-idea-n3"]({}, mkcx());
  assert.deepEqual(shown, [4]);
  rerender(v);
  key("tab");
  assert.deepEqual(shown, [4, 4]);
  v.ideaEdit(false, mkcx());
  v.ideaPicking(true, mkcx(), { id: "n3" });
  assert.deepEqual(shown, [4, 4, 4]);
});

test("a written idea is shown even when the list was scrolled down", async () => {
  const { v, shown } = await openWith(many(5));
  v.iw.input.set_value("One more");
  v.iw.input.fire("submit", mkcx());
  assert.deepEqual(shown, [1]);
});

test("after a deletion the idea that takes the place is in view", async () => {
  const { v, shown } = await openWith(many(3));
  v.ideaRemove({ id: "n0" }, mkcx());
  assert.deepEqual(shown, [1]);
});
