import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, reset, InputState } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";
import { parseConfig } from "../lib/config.js";
import { buildSidebar, buildStatus } from "../lib/tree.js";
import { t, formatAge } from "../lib/i18n.js";

const { sidebarView } = await import("../ui/sidebar.js");
const tk = tokens(true);
const c = tk.color;
const LANG = "ru";
const tr = (k, p) => t(LANG, k, p);
const cx = { stop_propagation() {}, notify() {} };

const CFG = parseConfig(JSON.stringify({ version: 1, sidebar: { expandOnlyCurrent: false }, worlds: [
  { id: "sh", name: "Ashdown", hue: 305, projects: [{ id: "shop", name: "patrons", folder: "/x" }] }] }), "/Users/a");
const S = (id, sessionState, over = {}) => ({ id, agent: "claude", name: `n-${id}`, task: null, worldId: "sh", projectId: "shop",
  cwd: "/x", branch: null, lastAt: 1, state: sessionState, blocking: false, archived: false, children: [], question: null, shown: false,
  tab: `t${id}`, ...over });
const model = (tab, sessions) => {
  const status = buildStatus(sessions, CFG, { t: tr });
  return { tab, waiting: status.count, worlds: buildSidebar(sessions, CFG, null), status: tab === "status" ? status : undefined };
};
const UI = { now: 10, hoveredProject: null, hovered: null, editing: null, project: "shop" };
const logged = (log) => new Proxy({}, { get: (_t, k) => (...a) => { log.push([k, ...a.filter((x) => x !== cx)]); } });
const draw = (m, ui = {}, log = []) => { reset(); return sidebarView(m, { ...UI, ...ui }, tk, LANG, logged(log)); };
const callsAfter = (id) => state.calls.slice(state.calls.findIndex((x) => x[0] === "id" && x[1] === id) + 1);
const lostSleeper = () => S("z", "sleeping", { worldId: null, projectId: null, cwd: "/elsewhere" });

test("Other has no project head to carry its sleeping count, so the count is a dim row of its own", () => {
  draw(model("worlds", [S("r", "working", { worldId: null, projectId: null, cwd: "/elsewhere" }), lostSleeper()]));
  const row = state.ids.find((id) => id.startsWith("pb-z-"));
  assert.ok(row, "the sleeping row");
  assert.ok(state.texts.includes(tr("sidebar.sleepingN", { n: 1 })));
  assert.deepEqual(callsAfter(row).find((x) => x[0] === "text_color"), ["text_color", c.fg3]);
  assert.ok(!state.ids.some((id) => id.startsWith("pb-p-") && id.includes(":other")), "no project head for Other");
});

test("a project row tells hoverProject where the pointer is; its more and + show only while it is there", () => {
  const log = [];
  const m = model("worlds", [S("r", "working")]);
  draw(m, {}, log);
  const id = state.ids.find((x) => x.startsWith("pb-p-"));
  const key = id.slice("pb-p-".length);
  state.on[id].on_hover(true, cx);
  assert.deepEqual(log, [["hoverProject", key, true]]);
  assert.ok(!state.ids.includes("pb-more-p-shop"));
  assert.ok(!state.attached.includes(`pb-add-${key}`), "no + before the pointer is there");
  draw(m, { hoveredProject: key });
  assert.ok(state.ids.includes("pb-more-p-shop"));
  assert.ok(state.attached.includes(`pb-add-${key}`), "the + while it is there");
});

test("Esc in a world's rename field ends it through cancelRename; another key leaves it", () => {
  const log = [];
  draw(model("worlds", [S("r", "working")]), { editing: { kind: "world", id: "sh", state: InputState.new() } }, log);
  let stopped = 0;
  const keyCx = { ...cx, stop_propagation() { stopped++; } };
  for (const f of state.keyDown) f({ key: "a" }, keyCx);
  assert.deepEqual(log, []);
  for (const f of state.keyDown) f({ key: "escape" }, keyCx);
  assert.deepEqual(log.map((x) => x[0]), ["cancelRename"]);
  assert.equal(stopped, 1);
});

const has = (...call) => state.calls.some((x) => x.length === call.length && x.every((v, i) => v === call[i]));
const textAt = (text) => state.calls.findIndex((x) => x[0] === "child" && x[1] === text);
const partOf = (text) => {
  const at = textAt(text);
  let from = at;
  while (from > 0 && !["flex_none", "flex_1"].includes(state.calls[from][0])) from--;
  return state.calls.slice(from, at);
};
const blockCalls = () => state.calls.filter((x) => x[0] === "overflow_hidden").length;
const LINE_FROM = 8 + tk.size.tile + 8;
const blockFills = () => state.calls.flatMap((x, i) => (x[0] === "overflow_hidden" ? [state.calls.slice(i, i + 3).find((y) => y[0] === "bg")[1]] : []));
const rowHover = (id) => state.hovers.filter((x) => x.id === id).map((x) => hoverBg(x.fn));
const hoverBg = (f) => { let bg; const h = { bg: (x) => { bg = x; return h; } }; f(h); return bg; };
const blockOf = (...ss) => draw(model("status", ss));
const rowSel = (id) => callsAfter(`pb-st-${id}`).some((x) => x[0] === "bg" && x[1] === c.sel);

const WORLD = { bg: tk.tint.halo(tk.channel(305)), text: tk.channel(305) };
const NEUTRAL_CHIP = { bg: c.raise, text: c.fg2 };
const assertChip = (text, look = WORLD) => {
  const chip = partOf(text);
  const want = [["flex_none"], ["h", 16], ["max_w", 110], ["px", 6], ["rounded", 4], ["bg", look.bg],
    ["truncate"], ["text_size", 11], ["font_weight", 500], ["text_color", look.text]];
  for (const w of want) assert.ok(chip.some((x) => x.length === w.length && x.every((v, i) => v === w[i])), `chip has ${JSON.stringify(w)}`);
};

test("a Status row with nothing to say keeps the row2 height and its second line, so the list never jumps", () => {
  draw(model("status", [S("i", "idle")]));
  assert.deepEqual(callsAfter("pb-st-i").slice(0, 2), [["h", tk.size.row2], ["flex_none"]]);
  assert.ok(callsAfter("pb-st-i").slice(0, 12).some((x) => x[0] === "justify_center"));
  assert.ok(state.attached.includes("pb-st2-i"), "the second line is there");
  assert.ok(state.texts.includes("patrons") && !state.texts.includes(tr("sep")), "the project chip alone, no separator");
  assertChip("patrons");
});

test("a Status row with no project and nothing to say has «Другое» alone on its chip", () => {
  blockOf(S("o", "idle", { worldId: null, projectId: null }));
  assertChip(tr("sidebar.other"), NEUTRAL_CHIP);
  assert.ok(!state.texts.includes(tr("sep")));
});

test("hidePreviews: the second line is the project alone and the row keeps its height", () => {
  const cfg = parseConfig(JSON.stringify({ version: 1, sidebar: { hidePreviews: true }, worlds: [
    { id: "sh", name: "Ashdown", hue: 305, projects: [{ id: "shop", name: "patrons", folder: "/x" }] }] }), "/Users/a");
  const ss = [S("w", "waiting", { question: "Commit?" })];
  reset();
  sidebarView({ tab: "status", waiting: 1, worlds: [], status: buildStatus(ss, cfg, { t: tr }) }, UI, tk, LANG, logged([]));
  assert.ok(!state.texts.includes("Commit?") && !state.texts.includes(tr("sep")));
  assertChip("patrons");
  assert.deepEqual(callsAfter("pb-st-w").slice(0, 1), [["h", tk.size.row2]]);
});

test("a long project is cut at 110 and the agent's words take the rest of the line; the name line is not touched", () => {
  const long = "p".repeat(60);
  const cfg = parseConfig(JSON.stringify({ version: 1, worlds: [
    { id: "sh", name: "Ashdown", hue: 305, projects: [{ id: "shop", name: long, folder: "/x" }] }] }), "/Users/a");
  const words = "w".repeat(80);
  const ss = [S("d", "done", { outcome: words })];
  reset();
  sidebarView({ tab: "status", waiting: 0, worlds: [], status: buildStatus(ss, cfg, { t: tr }) }, UI, tk, LANG, logged([]));
  assertChip(long);
  assert.ok(!state.texts.includes(tr("sep")), "no separator between the chip and the words");
  const said = partOf(words);
  assert.ok(said.some((x) => x[0] === "flex_1") && said.some((x) => x[0] === "truncate") && said.some((x) => x[0] === "min_w"));
  const nameAt = partOf("n-d");
  assert.ok(nameAt.some((x) => x[0] === "flex_1") && !nameAt.some((x) => x[0] === "max_w"));
});

test("a group is one block: the waiting one tinted, the others panel; N rows, N-1 dividers from the text edge; one row, none", () => {
  blockOf(S("w", "waiting", { question: "Q?" }), S("w2", "waiting", { question: "Q2?" }), S("r", "working"));
  assert.deepEqual(blockFills(), [tk.tint.wait, c.block]);
  assert.equal(state.calls.filter((x) => x[0] === "ml" && x[1] === LINE_FROM).length, 1);
  assert.equal(blockCalls(), 2);
  blockOf(S("r", "working"));
  assert.equal(state.calls.filter((x) => x[0] === "ml" && x[1] === LINE_FROM).length, 0, "a group of one has no divider");
  assert.equal(blockCalls(), 1);
});

test("a finished, unopened session is bold with the unread dot; other states have no dot", () => {
  blockOf(S("d", "done", { outcome: "ok" }));
  assert.ok(partOf("n-d").some((x) => x[0] === "font_weight" && x[1] === 600));
  assert.ok(has("bg", c.unread) && has("size", tk.size.led));
  for (const st of ["waiting", "working", "idle"]) {
    blockOf(S("s", st));
    assert.ok(!has("bg", c.unread), st);
    assert.ok(partOf("n-s").some((x) => x[0] === "font_weight" && x[1] === 500), st);
  }
});

test("the age is wait for a waiting row, blockQuiet for the others, absent for a working one", () => {
  blockOf(S("w", "waiting", { question: "Q?" }), S("r", "working"), S("d", "done", { outcome: "ok" }));
  const age = formatAge(LANG, 9);
  const parts = state.texts.filter((x) => x === age).length;
  assert.equal(parts, 2, "waiting and done, not working");
  const first = partOf(age);
  assert.ok(first.some((x) => x[0] === "text_color" && x[1] === c.wait));
  assert.ok(partOf(age).some((x) => x[0] === "text_color" && x[1] === c.wait));
  assert.ok(has("text_color", c.blockQuiet));
  assert.notEqual(c.blockQuiet, c.fg3);
});

test("the agent's words on the second line are blockQuiet, but fg on a waiting row", () => {
  blockOf(S("w", "waiting", { question: "Q?" }), S("d", "done", { outcome: "All green" }));
  const colorOf = (text) => partOf(text).find((x) => x[0] === "text_color")[1];
  assert.equal(colorOf("All green"), c.blockQuiet);
  assert.equal(colorOf("Q?"), c.fg);
});

test("a hovered done row has its cross and «ещё» where the age and the dot were; a shown row is sel, the others raise on hover", () => {
  blockOf(S("d", "done", { outcome: "ok" }));
  const resting = state.texts.includes(formatAge(LANG, 9));
  assert.ok(resting && !state.ids.includes("pb-x-d"));
  draw(model("status", [S("d", "done", { outcome: "ok" })]), { over: "s:d" });
  assert.ok(state.ids.includes("pb-x-d") && state.ids.includes("pb-more-st-d"));
  assert.ok(!state.texts.includes(formatAge(LANG, 9)) && !has("bg", c.acc), "no age, no dot");
  assert.ok(state.ids.indexOf("pb-x-d") < state.ids.indexOf("pb-more-st-d"), "the cross first");
  draw(model("status", [S("d", "done", { shown: true })]));
  assert.ok(rowSel("d") && rowHover("pb-st-d").length === 0, "a shown row is sel, with no hover of its own");
  draw(model("status", [S("d", "done")]));
  assert.ok(!rowSel("d"));
  assert.deepEqual(rowHover("pb-st-d"), [c.raise], "an unshown row's hover background is raise");
});

test("a shown row keeps its sel fill while it is renamed", () => {
  draw(model("status", [S("d", "done", { shown: true })]), { editing: { kind: "session", id: "d", state: InputState.new() } });
  assert.ok(rowSel("d"));
  draw(model("status", [S("d", "done")]), { editing: { kind: "session", id: "d", state: InputState.new() } });
  assert.ok(!rowSel("d"));
});

test("a session's name is fg while it waits, works or is done, fg2 when it is idle", () => {
  for (const [st, color] of [["waiting", c.fg], ["working", c.fg], ["done", c.fg], ["idle", c.fg2]]) {
    draw(model("worlds", [S("s", st)]));
    const at = state.calls.findIndex((x) => x[0] === "child" && x[1] === "n-s");
    const colors = state.calls.slice(0, at).filter((x) => x[0] === "text_color");
    assert.deepEqual(colors.at(-1), ["text_color", color], st);
  }
});

test("in Status every session name is fg, a free one too, with the same weights", () => {
  for (const [st, shown, weight] of [["waiting", false, 500], ["idle", false, 500], ["idle", true, 600], ["done", false, 600], ["working", false, 500]]) {
    draw(model("status", [S("s", st, { shown })]));
    const at = state.calls.findIndex((x) => x[0] === "child" && x[1] === "n-s");
    const before = state.calls.slice(0, at);
    assert.deepEqual(before.filter((x) => x[0] === "text_color").at(-1), ["text_color", c.fg], `${st} ${shown}`);
    assert.deepEqual(before.filter((x) => x[0] === "font_weight").at(-1), ["font_weight", weight], `${st} ${shown} weight`);
  }
});

const worldNameColor = (view, name) => {
  reset();
  sidebarView({ ...model("worlds", [S("s", "working")]), worlds: buildSidebar([S("s", "working")], CFG, null, [], view ?? {}) }, { ...UI }, tk, LANG, logged([]));
  const at = state.calls.findIndex((x) => x[0] === "child" && x[1] === name);
  return state.calls.slice(0, at).filter((x) => x[0] === "text_color").at(-1)[1];
};

test("a world's name is fg while it is expanded and fg2 while it is collapsed, like a project's", () => {
  assert.equal(worldNameColor(null, "Ashdown"), c.fg);
  assert.equal(worldNameColor({ collapsedWorlds: ["sh"] }, "Ashdown"), c.fg2);
});

const lastBefore = (name, kind) => {
  const at = state.calls.findIndex((x) => x[0] === "child" && x[1] === name);
  return state.calls.slice(0, at).filter((x) => x[0] === kind).at(-1)[1];
};

test("a world's name is 13 px and weight 600 in both states, as large as a project's", () => {
  for (const view of [null, { collapsedWorlds: ["sh"] }]) {
    worldNameColor(view, "Ashdown");
    assert.equal(lastBefore("Ashdown", "text_size"), 13);
    assert.equal(lastBefore("Ashdown", "font_weight"), 600);
  }
});

test("the Pinned head's name is 13 px, weight 600 and fg", () => {
  const pinned = { ...S("p", "working"), pinnedAt: 1 };
  reset();
  sidebarView({ ...model("worlds", [pinned]), pinned: [pinned] }, { ...UI }, tk, LANG, logged([]));
  assert.equal(lastBefore(t(LANG, "sidebar.pinned"), "text_size"), 13);
  assert.equal(lastBefore(t(LANG, "sidebar.pinned"), "font_weight"), 600);
  assert.equal(lastBefore(t(LANG, "sidebar.pinned"), "text_color"), c.fg);
});

test("every name starts on one vertical line: a shell, Pinned and the empty row keep an empty slot of the signal's size first", () => {
  const firstSize = (id) => callsAfter(id).find((x) => x[0] === "size");
  draw(model("worlds", []));
  assert.deepEqual(firstSize("pb-none"), ["size", tk.size.icon]);
  const shell = { address: "w1:p1", title: "zsh", shown: false };
  const m = model("worlds", [S("r", "working")]);
  m.worlds[0].projects[0].items.push({ kind: "shell", shell });
  draw({ ...m, pinned: [S("p", "working")] });
  assert.deepEqual(firstSize("pb-sh-w1:p1"), ["size", tk.size.icon]);
  assert.deepEqual(firstSize("pb-pinned"), ["size", tk.size.icon]);
});
