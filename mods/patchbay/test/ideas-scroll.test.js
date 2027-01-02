import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { state, H } from "./stubs/ui.mjs";
import { NOW, tk, mkcx, popup, key, rerender, registerFileHooks, data } from "./ideas-window-kit.mjs";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const { listMaxOf } = await import("../ui/ideas.js");

registerFileHooks();
afterEach(() => { delete globalThis.window; });

const many = (n) => Array.from({ length: n }, (_, i) => ({ id: `n${i}`, title: `Idea ${i}`, body: "", projectId: null, session: null, at: NOW - i * 1000 }));
const keep = (ideas) => writeFileSync(join(data, "ideas.json"), JSON.stringify({ version: 1, ideas }));
const FULL = 12 * tk.size.row2 + 8;
const listMax = () => state.calls.filter(([m]) => m === "max_h").map(([, v]) => v);

async function openWith(ideas) {
  keep(ideas);
  const v = await popup(), shown = [];
  v.iw.scroll = { scroll_to_item: (i) => shown.push(i), release() {} };
  return { v, shown };
}

test("the list is 12 rows high at most, and in a low window only as high as leaves the field and the keys line in the part Herdr shows", () => {
  const around = tk.size.head + tk.size.row + 4;
  assert.equal(listMaxOf(1000, 1, tk.size), FULL);
  assert.equal(listMaxOf(500, 1, tk.size), 425 - around);
  assert.equal(listMaxOf(500, 1.25, tk.size), 340 - around);
  assert.equal(listMaxOf(100, 1, tk.size), 4 * tk.size.row, "a tiny window still shows a few rows");
  assert.equal(listMaxOf(undefined, 1, tk.size), FULL);
});

test("the window takes its list's height from Herdr's window and the zoom", async () => {
  H.settings = { dark: true, zoom: 1.25 };
  globalThis.window = { viewport_size: () => ({ width: 900, height: 500 }) };
  await openWith(many(15));
  assert.deepEqual(listMax(), [listMaxOf(500, 1.25, tk.size)]);
});

test("a chosen idea opens into a card that may be taller than its row, so a click, editing and the project list bring it into view, not only the arrows", async () => {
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
  v.ideaAct({ id: "n0" }, "delete", mkcx());
  assert.deepEqual(shown, [1]);
});
