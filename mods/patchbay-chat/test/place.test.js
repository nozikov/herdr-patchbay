import { test } from "node:test";
import assert from "node:assert/strict";
import { firstUnseen, remember } from "../place.js";
import { SEEN } from "../chat/shared.js";

const u = (id, text, from) => ({ kind: "user", id, text, at: 1, images: 0, ...(from ? { from } : {}) });
const items = [u("u1", "a"), { kind: "agent", id: "a1", text: "x", at: 2 }, u("u2", "b")];

test("firstUnseen: the item after the seen one", () => {
  assert.equal(firstUnseen(items, "u1"), "a1");
  assert.equal(firstUnseen(items, "a1"), "u2");
});

test("firstUnseen: null when nothing to point at", () => {
  assert.equal(firstUnseen(items, "zzz"), null);
  assert.equal(firstUnseen(items, null), null);
  assert.equal(firstUnseen(items, undefined), null);
  assert.equal(firstUnseen(items, "u2"), null);
});

test("remember: newest 200 sessions, pure", () => {
  let m = {};
  for (let i = 0; i < 201; i++) m = remember(m, `s${i}`, "x", i);
  assert.equal(Object.keys(m).length, 200);
  assert.equal(m.s0, undefined);
  assert.deepEqual(m.s200, { id: "x", at: 200 });
  const before = { a: { id: "1", at: 1 } };
  const after = remember(before, "b", "2", 2);
  assert.deepEqual(Object.keys(before), ["a"]);
  assert.deepEqual(after.b, { id: "2", at: 2 });
});

test("remember: null map, falsy session or id", () => {
  assert.deepEqual(remember(null, "s", "i", 5), { s: { id: "i", at: 5 } });
  const m = { a: { id: "1", at: 1 } };
  assert.equal(remember(m, "", "i", 5), m);
  assert.equal(remember(m, "s", "", 5), m);
  assert.deepEqual(remember(undefined, null, "i", 5), {});
});

test("SEEN is a shared-state key", () => {
  assert.equal(SEEN, "patchbay.chat.seen");
});

import "./stubs/hooks.mjs";
import { state } from "./stubs/ui.mjs";
import { RowHeights } from "../row-heights.js";
const { default: Chat } = await import("../main.js");
const { uiOf } = await import("../lib.js");

const agentItem = (id) => ({ kind: "agent", id, text: "x", at: 2 });
function chatShownAtTheBottomOfAbc(over = {}) {
  const c = Object.create(Chat.prototype);
  const scrolls = [];
  Object.assign(c, { tk: uiOf(null), side: false, shown: true, addr: "t1", queues: new Map(), note: null, phase: "ready",
    kind: "claude", machine: null, tail: { start: 0, path: "/x/abc.jsonl", earlier: async () => false },
    conv: { items: [u("u1", "a"), agentItem("a1"), u("u2", "b"), agentItem("a2")] }, width: 600, opened: new Set(),
    results: new Map(), unfolded: new Set(), workOpen: new Set(), natural: new Map(), heights: new RowHeights(), measureGen: 0,
    pinned: true, stick: false, anchor: null, reanchor: false, range: null, newAt: null, tocOpen: false, toc: null,
    placeDue: true, leftLast: null, scroll: { scroll_to_item: (i, s) => scrolls.push([i, s]), scroll_to_bottom() {} }, ...over });
  c.scrolls = scrolls;
  c.drawn = () => { const rows = c.rows(); c.placed(rows, rows.map(() => 40)); };
  return c;
}
const cxP = () => ({ notify() {}, spawn() {}, sleep: async () => {}, timer: { after() {} } });
const resetState = (seen) => Object.assign(state, { shared: seen === undefined ? {} : { [SEEN]: seen }, sets: [] });

test("placeOpen: the last item seen leaves the list at the bottom", () => {
  resetState({ abc: { id: "a2", at: 1 } });
  const c = chatShownAtTheBottomOfAbc();
  c.placeOpen(cxP());
  assert.equal(c.newAt, null);
  assert.equal(c.pinned, true);
  assert.equal(c.placeDue, false);
});

test("placeOpen: a seen id not among the items: null, no throw", () => {
  resetState({ abc: { id: "gone", at: 1 } });
  const c = chatShownAtTheBottomOfAbc();
  c.placeOpen(cxP());
  assert.equal(c.newAt, null);
  assert.equal(c.pinned, true);
  resetState(undefined);
  const d = chatShownAtTheBottomOfAbc({ tail: { start: 0, path: null } });
  d.placeOpen(cxP());
  assert.equal(d.newAt, null);
});

test("placeOpen: an earlier item seen: «New» before the next, unpinned, anchored to its row", () => {
  resetState({ abc: { id: "a1", at: 1 } });
  const c = chatShownAtTheBottomOfAbc();
  c.placeOpen(cxP());
  assert.equal(c.newAt, "u2");
  assert.equal(c.pinned, false);
  assert.equal(c.anchor.id, "new");
  assert.equal(c.reanchor, true);
  assert.ok(c.rows().some((r) => r.kind === "new"));
});

test("placeOpen: the side copy does nothing", () => {
  resetState({ abc: { id: "a1", at: 1 } });
  const c = chatShownAtTheBottomOfAbc({ side: true });
  c.placeOpen(cxP());
  assert.equal(c.newAt, null);
  assert.equal(c.pinned, true);
});

test("placeSeen: remembers the last item, the divider gone; nothing written when nothing changed", () => {
  resetState({});
  const c = chatShownAtTheBottomOfAbc({ newAt: "u2", pinned: true, anchor: { id: "new", until: Date.now() + 3000, hold: "place" } });
  c.placeSeen();
  assert.equal(c.newAt, null);
  assert.equal(c.anchor, null);
  assert.deepEqual(state.sets.map(([k, v]) => [k, v.abc.id]), [[SEEN, "a2"]]);
  c.placeSeen();
  assert.equal(state.sets.length, 1);
  chatShownAtTheBottomOfAbc({ side: true }).placeSeen();
  assert.equal(state.sets.length, 1);
});

test("placeSeen: at most 200 sessions kept", () => {
  const many = {};
  for (let i = 0; i < 200; i++) many[`s${i}`] = { id: "x", at: i };
  resetState(many);
  chatShownAtTheBottomOfAbc().placeSeen();
  const m = state.sets[0][1];
  assert.equal(Object.keys(m).length, 200);
  assert.equal(m.abc.id, "a2");
  assert.equal(m.s0, undefined);
});

test("placeLeave: the last item whose row was on screen; hidden or side: nothing", () => {
  resetState({});
  const c = chatShownAtTheBottomOfAbc({ pinned: false });
  const rows = c.rows();
  const end = rows.findIndex((r) => r.id === "u2" || r.blk === "u2");
  c.range = { start: 0, end };
  c.placeLeave();
  assert.equal(state.sets.at(-1)[1].abc.id, "a1");
  resetState({});
  chatShownAtTheBottomOfAbc({ shown: false }).placeLeave();
  chatShownAtTheBottomOfAbc({ side: true }).placeLeave();
  assert.equal(state.sets.length, 0);
  chatShownAtTheBottomOfAbc({ pinned: true, range: { start: 0, end: 1 } }).placeLeave();
  assert.equal(state.sets.at(-1)[1].abc.id, "a2");
});

test("following another agent forgets the divider, the dots' place, the conversation's texts and the open search", () => {
  resetState({});
  const c = chatShownAtTheBottomOfAbc({ newAt: "u2", navAt: "u1", texts: { items: [], end: 5 }, find: { open: true }, placeDue: false,
    leaveDraft() {}, wakeUp() {}, tail: { start: 0, path: "/x/abc.jsonl", open() {}, reset() {} }, cmds: [], slashOff: null });
  c.follow_to("t2");
  assert.equal(c.newAt, null);
  assert.equal(c.navAt, null);
  assert.equal(c.texts, null);
  assert.equal(c.find.open, false);
  assert.equal(c.placeDue, true);
});

test("goTo: a loaded message: its first row to the top, the list unpinned", async () => {
  resetState({});
  const c = chatShownAtTheBottomOfAbc();
  await c.goTo("u2", cxP());
  c.drawn();
  const rows = c.rows();
  const i = rows.findIndex((r) => r.id === "u2" || r.blk === "u2");
  assert.deepEqual(c.scrolls, [[i, "top"]]);
  assert.equal(c.pinned, false);
  assert.equal(c.anchor.id, rows[i].id);
});

test("goTo: a message whose pictures sit above its bubble goes to the picture row, the first of its block", async () => {
  resetState({});
  const c = chatShownAtTheBottomOfAbc({});
  Object.assign(c.conv.items.find((x) => x.id === "u2"), { images: 1 });
  c.pictures = new Map([[`${c.tail.path}|u2|own`, { state: "ok", pics: [{ path: "data/p.png", w: 40, h: 30 }] }]]);
  await c.goTo("u2", cxP());
  c.drawn();
  const rows = c.rows();
  assert.equal(rows[c.scrolls[0][0]].kind, "pics");
  assert.equal(c.anchor.id, "th:u2.0");
});

test("goTo: not loaded and nothing earlier: says so", async () => {
  resetState({});
  const c = chatShownAtTheBottomOfAbc();
  await c.goTo("zzz", cxP());
  c.drawn();
  assert.equal(c.scrolls.length, 0);
  assert.equal(c.note.text, c.tk.text.notLoaded);
});

const { onWheel } = await import("../ui/list.js");

test("placeTick: the anchor gone and the bottom on screen with «New» shown: follows again, place kept", () => {
  resetState({});
  const c = chatShownAtTheBottomOfAbc({ newAt: "u2", pinned: false, anchor: { id: "new", until: Date.now() + 3000 } });
  const n = c.rows().length;
  c.range = { start: 0, end: n };
  c.placeTick(cxP());
  assert.equal(c.pinned, false, "held: not yet");
  c.anchor = { id: "new", until: Date.now() - 1 };
  c.range = { start: 0, end: n - 1 };
  c.placeTick(cxP());
  assert.equal(c.pinned, false, "the bottom not on screen");
  c.range = { start: 0, end: n };
  c.placeTick(cxP());
  assert.equal(c.pinned, true);
  assert.equal(c.stick, true);
  assert.equal(c.newAt, null);
  assert.equal(state.sets.at(-1)[1].abc.id, "a2");
});

test("the wheel lets go of a held row", () => {
  const c = chatShownAtTheBottomOfAbc({ pinned: false, anchor: { id: "new", until: Date.now() + 3000, hold: "place" }, range: { start: 0, end: 2 },
    loadEarlier() {} });
  onWheel(c, c.rows())({ delta: { y: -10 } }, cxP());
  assert.equal(c.anchor, null);
});

test("shown again after scrolling up: «New» before what came while hidden, the list not moved", () => {
  resetState({});
  const c = chatShownAtTheBottomOfAbc({ pinned: false, placeDue: false });
  c.range = { start: 0, end: 2 };
  c.placeLeave();
  c.shown = false;
  c.conv = { items: [...c.conv.items, agentItem("a3")] };
  c.shown = true;
  c.placeShown(cxP());
  assert.equal(c.newAt, "a3");
  assert.equal(c.anchor, null);
  assert.equal(c.reanchor, false);
  assert.equal(c.pinned, false);
});

test("shown again after leaving at the bottom: opened at «New» as on a real open", () => {
  resetState({});
  const c = chatShownAtTheBottomOfAbc({ pinned: true, placeDue: false });
  c.placeLeave();
  c.shown = false;
  c.conv = { items: [...c.conv.items, agentItem("a3")] };
  c.shown = true;
  c.placeShown(cxP());
  assert.equal(c.newAt, "a3");
  assert.equal(c.anchor.id, "new");
  assert.equal(c.pinned, false);
});

test("a turn ends while shown at the bottom: the place is kept; scrolled up, hidden or side: not", () => {
  resetState({});
  chatShownAtTheBottomOfAbc({ pinned: false }).placeTurnEnd();
  chatShownAtTheBottomOfAbc({ shown: false }).placeTurnEnd();
  chatShownAtTheBottomOfAbc({ side: true }).placeTurnEnd();
  assert.equal(state.sets.length, 0);
  chatShownAtTheBottomOfAbc().placeTurnEnd();
  assert.equal(state.sets.at(-1)[1].abc.id, "a2");
});

test("the follow loop keeps the place after a turn's last records", async () => {
  resetState({});
  const c = chatShownAtTheBottomOfAbc({ pullFirst: true, phase: "ready", addr: "t1", tail: { start: 0, path: "/x/abc.jsonl" } });
  let kept = 0;
  c.pull = async () => {}; c.locate = async () => {}; c.readActivity = async () => {}; c.readHint = async () => {};
  c.diagramsFor = async () => {}; c.thumbsFor = async () => {}; c.publishDebug = () => {};
  c.placeTurnEnd = () => { kept++; };
  let n = 0;
  c.nap = async () => { if (++n > 1) throw new Error("stop"); };
  c.shown = false;
  await c.follow(cxP()).catch(() => {});
  assert.equal(kept, 1);
});

test("another log file in the same terminal: no stray divider or held row", async () => {
  const c = Object.create(Chat.prototype);
  state.shared = { "patchbay.sessions": { boot: 10 } };
  state.hc = async (args) => (args[0] === "get"
    ? { code: 0, stdout: JSON.stringify({ state: "live", status: { app: "claude-code" }, foreground: { pid: 42, name: "claude", argv: ["claude"], cwd: "/r" } }) }
    : { code: 0, stdout: "" });
  state.exec = async (cmd, args) => ({ stdout: cmd === "sh" && args[2] === "chat" ? "/l/s2.jsonl\n" : "" });
  const cx = { spawn: (f) => f(cx), notify() {}, sleep: async () => {} };
  Object.assign(c, { addr: "t1", dflts: {}, cmdsFor: null, opened: new Set(), results: new Map(), enterDraft() {},
    set: (p) => { c.phase = p; }, tail: { open: () => true }, newAt: "u2", anchor: { id: "new", until: Date.now() + 3000 } });
  await c.locate(cx);
  state.hc = null; state.exec = null;
  assert.equal(c.newAt, null);
  assert.equal(c.anchor, null);
});

test("goTo waits for a page already loading before calling the message not loaded", async () => {
  resetState({});
  const c = chatShownAtTheBottomOfAbc({ loadingEarlier: true });
  let slept = 0;
  c.tail = { start: 100, path: "/x/abc.jsonl", earlierTo: async () => { c.tail.start = 0; return true; } };
  c.rebuild = async () => { c.conv = { items: [u("u0", "old"), ...c.conv.items] }; };
  const cx = { ...cxP(), sleep: async () => { if (++slept === 3) c.loadingEarlier = false; } };
  await c.goTo("u0", cx);
  c.drawn();
  assert.equal(c.note, null);
  assert.equal(c.scrolls.length, 1);
});

