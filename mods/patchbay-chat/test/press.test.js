import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { chat } from "./rows-snapshot.mjs";

const { CHAR_W, ACT_PAD } = await import("../ui/look.js");
const { clock } = await import("../chat/press.js");

const at = (h, m, daysAgo = 0) => { const d = new Date(); d.setDate(d.getDate() - daysAgo); d.setHours(h, m, 0, 0); return d.getTime(); };
const band = (bar) => ({ id: `band-${bar.id}`, kind: "band", bar });
const bar = (over = {}) => ({ id: "u1", side: "agent", at: at(1, 11), acts: ["copy", "idea"], text: "hi", ...over });

test("barLayout: the time takes a fixed width, so the places after it never depend on how its digits draw", () => {
  const c = chat();
  const xs = (b) => c.barLayout(b).parts.filter((p) => p.what !== "time").map((p) => p.x);
  assert.deepEqual(xs(bar({ at: at(1, 11) })), xs(bar({ at: at(23, 58) })));
  assert.deepEqual(xs(bar({ at: at(1, 11, 3) })), xs(bar({ at: at(23, 58, 40) })));
});

test("barLayout: a text action is as wide as the longest of its words, Sent and Queued included, so it never moves as its word changes", () => {
  const c = chat({ width: 120 });
  const T = c.tk.text;
  const idea = c.barLayout(bar()).parts.find((p) => p.what === "idea");
  assert.equal(idea.label, T["side.ideaShort"]);
  const longest = Math.max(...["side.ideaShort", "side.sent", "side.queued", "side.sending"].map((k) => String(T[k]).length));
  assert.ok(longest > String(T["side.ideaShort"]).length);
  assert.equal(idea.w, Math.ceil(longest * CHAR_W) + 2 * ACT_PAD);
});

test("clock: a message's time is 14:05 today, else its day and month too, in the published month words", () => {
  const months = "Jan,Feb,Mar,Apr,May,Jun,Jul,Aug,Sep,Oct,Nov,Dec";
  assert.equal(clock(at(14, 5), months), "14:05");
  const d = new Date(at(9, 7, 40));
  assert.equal(clock(d.getTime(), months), `${d.getDate()} ${months.split(",")[d.getMonth()]} 09:07`);
  assert.equal(clock(0, months), "");
});

test("barLayout: text actions too wide for the column take their short words", () => {
  const c = chat({ width: 120 });
  const idea = c.barLayout(bar()).parts.find((p) => p.what === "idea");
  assert.equal(idea.label, c.tk.text["side.ideaShort"]);
});

test("hitBar: a press older than three seconds is on no part of the band; the time is never a button", () => {
  const c = chat();
  const b = bar();
  const parts = c.barLayout(b).parts;
  const copy = parts.find((p) => p.what === "copy"), time = parts.find((p) => p.what === "time");
  c.press = { x: copy.x + 1, at: Date.now() };
  assert.equal(c.hitBar(band(b)), "copy");
  c.press = { x: copy.x + 1, at: Date.now() - 3001 };
  assert.equal(c.hitBar(band(b)), null);
  c.press = { x: time.x + 1, at: Date.now() };
  assert.equal(c.hitBar(band(b)), null);
});

test("clickRow: a fold folds only from a press on its words, at the column's edge; a row of thinking only has nothing to open", () => {
  const c = chat();
  const folded = [];
  c.toggleFold = (row) => folded.push(row.id);
  const cx = { notify() {} };
  const rows = [{ id: "f1", kind: "fold" }, { id: "t1", kind: "tools", steps: [{ kind: "think" }] }];
  c.press = { x: c.edges().left + 50, at: Date.now() };
  c.clickRow("f1", rows, cx);
  c.press = { x: c.edges().left + 300, at: Date.now() };
  c.clickRow("f1", rows, cx);
  assert.deepEqual(folded, ["f1"]);
  c.loadResults = () => assert.fail("nothing to load");
  c.clickRow("t1", rows, cx);
  assert.equal(c.opened.has("t1"), false);
});

test("a band's text action is cut short inside its place, so a press is never on one action while it looks like the other", async () => {
  const { textAct } = await import("../ui/bar.js");
  const { state } = await import("./stubs/ui.mjs");
  const c = chat({ width: 120 });
  const b = bar();
  const idea = c.barLayout(b).parts.find((p) => p.what === "idea");
  const calls = [];
  state.calls = calls;
  try { textAct(c, b, idea, c.tk); } finally { state.calls = null; }
  const names = calls.map(([name]) => name);
  assert.ok(calls.some(([name, w]) => name === "w" && w === idea.w));
  assert.ok(names.includes("overflow_hidden") && names.includes("truncate"));
});
