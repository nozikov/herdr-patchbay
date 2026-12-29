import "./stubs/hooks.mjs";
import { registerHooks } from "node:module";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { until } from "./until.mjs";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { state, reset, H, resetHost } from "./stubs/ui.mjs";
import { fake, resetFake } from "./history-io-fake.mjs";

const FAKE_IO = new URL("./history-io-fake.mjs", import.meta.url).href;
const FAKED_IO = new Set(["./io/history.js", "./io/history-search.js"]);
registerHooks({
  resolve(spec, ctx, next) {
    if (FAKED_IO.has(spec) && ctx.parentURL?.endsWith("/patchbay/io.js")) return { url: FAKE_IO, shortCircuit: true };
    return next(spec, ctx);
  },
});

const { default: Patchbay } = await import("../main.js");
const { HISTORY_START, HISTORY_CLOSED, HISTORY_TYPING_MS, ROWS, TAB_SELECT } = await import("../roles/shared.js");
const { COPIED_MS } = await import("../roles/history-window.js");
const { t } = await import("../lib/i18n.js");

const dir = mkdtempSync(join(tmpdir(), "pb-historyw-"));
const data = join(dir, "data", "patchbay");
after(() => rmSync(dir, { recursive: true }));
const NOW = Date.now();
const MIN = 60000;
const ID = (n) => `0b6c2f5e-1a2b-4c3d-8e9f-${String(n).padStart(12, "0")}`;
const CONFIG = { language: "en", worlds: [{ id: "sh", name: "Ashdown", hue: 305, projects: [
  { id: "patrons", name: "patrons", type: "code-work", folder: "/w/patrons" },
  { id: "fines", name: "fines", type: "code-work", folder: "/w/fines" }] }] };

const conv = (n, over = {}) => ({ id: ID(n), agent: "claude", path: `/h/.claude/projects/-w/${ID(n)}.jsonl`, at: NOW - n * MIN,
  cwd: "/w/patrons", branch: null, title: `talk ${n}`, sidechain: false,
  first: { who: "you", at: NOW - n * MIN, text: `first ${n}` }, last: [{ who: "agent", at: NOW - n * MIN, text: `reply ${n}` }], ...over });
const result = (convs, inFiles = true) => ({ convs, hits: new Map(), counts: new Map(),
  inFiles: new Set(inFiles ? convs.map((c) => c.path) : []) });

let afters = [];
const handles = [];
const focusHandle = () => { const h = { focused: 0, released: 0, focus() { h.focused++; }, release() { h.released++; } }; handles.push(h); return h; };
const mkcx = () => ({
  spawn: (f) => f(mkcx()),
  timer: { every() {}, after(ms, f) { afters.push([ms, f]); } },
  focus_handle: focusHandle, bind_keys() {}, clipboard: null,
  write_to_clipboard(text) { H.clipboard = text; }, notify() {}, stop_propagation() {},
});
async function settle() {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
}
async function runAfters(ms) {
  const due = afters.filter(([at]) => at === ms);
  afters = afters.filter(([at]) => at !== ms);
  for (const [, f] of due) f(mkcx());
  await settle();
}

beforeEach(() => {
  rmSync(join(dir, "data"), { recursive: true, force: true });
  mkdirSync(data, { recursive: true });
  writeFileSync(join(data, "config.json"), JSON.stringify(CONFIG));
  writeFileSync(join(data, "sessions.json"), JSON.stringify({ version: 1, records: { [ID(1)]: { name: "Stored name", task: "AB-1" } } }));
  resetHost({ appHome: dir, home: "/h" });
  resetFake();
  fake.folders = new Set(["/w/patrons", "/w/fines"]);
  afters = [];
});

async function open(over = {}) {
  H.props = { role: "history", lang: "en", dark: true, overlay: "ovH", boot: NOW, ...over };
  const v = new Patchbay();
  v.init({}, mkcx());
  await until(() => v.hw.held || v.hw.state === "failed", "the window read its files and showed the first list");
  await settle();
  return v;
}
const draw = (v) => { reset(); v.render(); };
const searches = () => fake.calls.filter((c) => c[0] === "search");
async function type(v, text) {
  v.hw.input.set_value(text);
  v.hw.input.fire("change", mkcx());
  await settle();
}
const key = (v, k) => { draw(v); state.keyDown.at(-1)({ key: k, keystroke: k }, mkcx()); };
const idsShown = (v) => v.hw.rows.map((r) => r.id);

test("cmd-f and escape are bound once with the pb_history contexts (first in the file: the binding is made once per process)", async () => {
  const bound = [];
  H.props = { role: "history", lang: "en", overlay: "ovH" };
  const v = new Patchbay();
  v.init({}, { ...mkcx(), bind_keys: (b) => { bound.push(...b); } });
  await until(() => v.hw.held || v.hw.state === "failed", "the first window finished its own list before the next test counts calls");
  await settle();
  assert.deepEqual(bound.filter((b) => b.keystroke === "cmd-f").map((b) => [b.action, b.context]), [["pb_history_find", "pb_history"]]);
  assert.deepEqual(bound.filter((b) => b.keystroke === "escape").map((b) => b.context),
    ["pb_history", "pb_history > Input", "pb_history > TextArea", "pb_history > Textarea"]);
  assert.ok(bound.every((b) => b.keystroke !== "escape" || b.action === "pb_history_escape"));
});

test("opening with no query lists the recent conversations", async () => {
  fake.recent = async () => result([conv(2), conv(1)], false);
  const v = await open();
  assert.deepEqual(fake.calls.filter((c) => c[0] !== "outside").map((c) => c[0]), ["recent", "folder"]);
  assert.deepEqual(idsShown(v), [ID(1), ID(2)]);
  assert.equal(v.hw.rows[0].title, "Stored name", "the store's name reaches the rows");
  assert.equal(v.hw.picked, ID(1));
  draw(v);
  assert.ok(state.texts.includes(t("en", "history.recent")) && state.texts.includes("first 1"));
});

test("the field is made with the placeholder and takes the keyboard on open, at once and after the first frame; the root tracks the window's handle", async () => {
  const v = await open();
  assert.equal(v.hw.input.placeholder, t("en", "history.placeholder"));
  assert.equal(v.hw.input.focusAsked, 1);
  await runAfters(0);
  assert.equal(v.hw.input.focusAsked, 2);
  draw(v);
  assert.ok(state.calls.some((c) => c[0] === "track_focus" && c[1] === v.hw.handle));
});

test("typing waits 250 ms, then searches once with the latest text", async () => {
  const v = await open();
  await type(v, "bin");
  await type(v, "bin not");
  assert.equal(searches().length, 0);
  await runAfters(HISTORY_TYPING_MS);
  assert.equal(searches().length, 1);
  assert.deepEqual(searches()[0][1], ["bin", "not"]);
  assert.deepEqual([...searches()[0][2].names.keys()], [ID(1)], "the store's names go to the search too");
});

test("a result that arrives after a newer query was typed is dropped", async () => {
  let release;
  fake.search = (words) => (words[0] === "old" ? new Promise((r) => { release = () => r(result([conv(5, { title: "old talk" })])); }) : Promise.resolve(result([conv(6, { title: "new talk" })])));
  const v = await open();
  await type(v, "old");
  await runAfters(HISTORY_TYPING_MS);
  await type(v, "new");
  release();
  await settle();
  assert.deepEqual(idsShown(v), [], "typing alone outdates the search in flight, before its own search starts");
  await runAfters(HISTORY_TYPING_MS);
  assert.deepEqual(idsShown(v), [ID(6)]);
});

test("the scope switch re-filters the rows it already has and does not search again", async () => {
  fake.search = async () => result([conv(1), conv(2, { cwd: "/w/fines" })]);
  const v = await open({ projectId: "patrons", query: "talk" });
  assert.equal(searches().length, 1);
  assert.deepEqual(idsShown(v), [ID(1), ID(2)]);
  draw(v);
  assert.ok(state.ids.includes("pb-history-scope"));
  v.historyHandlers().scope("one", mkcx());
  await settle();
  assert.deepEqual(idsShown(v), [ID(1)]);
  v.historyHandlers().scope("all", mkcx());
  await settle();
  assert.deepEqual(idsShown(v), [ID(1), ID(2)]);
  assert.equal(searches().length, 1);
});

test("arrow keys move the selection and load that row's preview; the ends do not wrap", async () => {
  fake.recent = async () => result([conv(1), conv(2, { cwd: "/w/fines" })], false);
  const v = await open();
  key(v, "up");
  await settle();
  assert.equal(v.hw.picked, ID(1));
  key(v, "down");
  await settle();
  assert.equal(v.hw.picked, ID(2));
  assert.equal(v.hw.preview.folder, "/w/fines");
  assert.ok(fake.calls.some((c) => c[0] === "folder" && c[1] === "/w/fines"));
  key(v, "down");
  await settle();
  assert.equal(v.hw.picked, ID(2));
});

test("Enter resumes the picked row; Cmd-Enter asks for a worktree; neither does anything on a live row except Enter, which jumps", async () => {
  fake.recent = async () => result([conv(1)], false);
  let v = await open();
  v.hw.input.fire("submit", mkcx(), {});
  assert.equal(H.shared[HISTORY_START].kind, "resume");
  v = await open();
  v.hw.input.fire("submit", mkcx(), { secondary: true });
  assert.equal(H.shared[HISTORY_START].kind, "worktree");
  key(v, "cmd-enter");
  assert.equal(H.closed.length, 2, "an action fires once per window");
  delete H.shared[HISTORY_START];
  H.shared[ROWS] = { boot: NOW, rows: [{ id: ID(1), tab: "tab7", state: "working", program: "claude", projectId: "patrons" }] };
  v = await open();
  key(v, "cmd-enter");
  v.hw.input.fire("submit", mkcx(), { secondary: true });
  assert.equal(H.shared[HISTORY_START], undefined);
  key(v, "enter");
  assert.equal(H.shared[HISTORY_START], undefined);
  assert.deepEqual(H.runs.at(-1), [TAB_SELECT, { id: "tab7" }]);
});

test("Esc clears a typed query; a second Esc closes the window", async () => {
  fake.recent = async () => result([conv(1)], false);
  fake.search = async () => result([conv(3)]);
  const v = await open({ query: "talk" });
  assert.deepEqual(idsShown(v), [ID(3)]);
  draw(v);
  state.actions.pb_history_escape({}, mkcx());
  await settle();
  assert.equal(v.hw.input.value(), "");
  assert.deepEqual(idsShown(v), [ID(1)]);
  assert.deepEqual(H.closed, []);
  draw(v);
  state.actions.pb_history_escape({}, mkcx());
  assert.deepEqual(H.closed, ["ovH"]);
});

test("Cmd-F puts the cursor into the field", async () => {
  const v = await open();
  const before = v.hw.input.focusAsked;
  draw(v);
  state.actions.pb_history_find({}, mkcx());
  assert.equal(v.hw.input.focusAsked, before + 1);
});

test("resume publishes the start request with the agent, id, folder, name, task and project, and closes", async () => {
  fake.recent = async () => result([conv(1)], false);
  const v = await open();
  v.historyHandlers().resume(mkcx());
  assert.deepEqual(H.shared[HISTORY_START], { at: H.shared[HISTORY_START].at, kind: "resume", agent: "claude", id: ID(1),
    cwd: "/w/patrons", name: "Stored name", task: "AB-1", projectId: "patrons" });
  assert.equal(typeof H.shared[HISTORY_START].at, "number");
  assert.deepEqual(H.closed, ["ovH"]);
});

test("resume on a row whose folder is gone publishes nothing", async () => {
  fake.recent = async () => result([conv(1, { cwd: "/w/gone" })], false);
  const v = await open();
  assert.equal(v.hw.preview.canResume, false);
  v.historyHandlers().resume(mkcx());
  v.hw.input.fire("submit", mkcx(), {});
  assert.equal(H.shared[HISTORY_START], undefined);
  assert.deepEqual(H.closed, []);
  v.historyHandlers().worktree(mkcx());
  assert.equal(H.shared[HISTORY_START].kind, "worktree", "the worktree way stays open");
});

test("copy keeps the window open and puts the real id on the clipboard", async () => {
  fake.recent = async () => result([conv(1)], false);
  const v = await open();
  v.historyHandlers().copyId(mkcx());
  assert.equal(H.clipboard, ID(1));
  assert.deepEqual(H.closed, []);
  draw(v);
  assert.ok(state.texts.includes(t("en", "history.copied")));
  assert.ok(afters.some(([ms]) => ms === COPIED_MS));
  v.hw.copiedAt = Date.now() - COPIED_MS;
  draw(v);
  assert.ok(state.texts.includes(t("en", "history.copyId")) && !state.texts.includes(t("en", "history.copied")));
});

test("opened with a project and props.query, it searches at once over all projects and shows the switch to that project", async () => {
  fake.search = async () => result([conv(1), conv(2, { cwd: "/w/fines" })]);
  const v = await open({ projectId: "patrons", query: "talk" });
  assert.equal(searches().length, 1);
  assert.deepEqual(searches()[0][1], ["talk"]);
  assert.ok(!fake.calls.some((c) => c[0] === "recent"));
  assert.equal(v.hw.input.value(), "talk");
  assert.equal(v.historyScope(), "all");
  assert.deepEqual(idsShown(v), [ID(1), ID(2)]);
  draw(v);
  assert.ok(state.ids.includes("pb-history-scope-one"));
});

test("a failed search shows the failed state and keeps the previous rows", async () => {
  fake.recent = async () => result([conv(1)], false);
  fake.search = async () => { throw new Error("rg broke"); };
  const v = await open();
  await type(v, "talk");
  await runAfters(HISTORY_TYPING_MS);
  assert.equal(v.hw.state, "failed");
  assert.deepEqual(idsShown(v), [ID(1)]);
  draw(v);
  assert.ok(state.texts.includes(t("en", "history.failed")));
});

test("the outside sessions are asked once on open with the terminals' pids", async () => {
  H.terminals = [{ address: "t1", pid: 40, foreground: { pid: 41 } }, { address: "t2" }];
  fake.outside = new Set([ID(1)]);
  fake.recent = async () => result([conv(1)], false);
  const v = await open();
  assert.equal(v.hw.rows[0].outside, true);
  assert.equal(v.hw.preview.outside, true);
  await type(v, "talk");
  await runAfters(HISTORY_TYPING_MS);
  assert.deepEqual(fake.calls.filter((c) => c[0] === "outside"), [["outside", [40, 41]]]);
});

test("closing posts HISTORY_CLOSED, releases the field, the list's scroll and the handle, and drops a search still running", async () => {
  let release;
  fake.search = () => new Promise((r) => { release = () => r(result([conv(9, { title: "late talk" })])); });
  const v = await open();
  await type(v, "late");
  await runAfters(HISTORY_TYPING_MS);
  const scroll = v.hw.scroll;
  let scrollReleased = 0;
  scroll.release = () => { scrollReleased++; };
  v.close();
  assert.deepEqual(H.shared[HISTORY_CLOSED], { id: "ovH" });
  assert.equal(v.hw.input.released, 1);
  assert.equal(scrollReleased, 1);
  assert.equal(v.hw.handle.released, 1);
  release();
  await settle();
  assert.deepEqual(idsShown(v), []);
});

function heldSearches() {
  const held = new Map();
  fake.search = (words) => new Promise((r) => { held.set(words[0], () => r(result([conv(words[0].length, { title: `${words[0]} talk` })]))); });
  return held;
}

test("one search at a time: three quick queries run the first, never start the second, and start the third when the first ends", async () => {
  const held = heldSearches();
  const v = await open();
  for (const q of ["a", "bb", "ccc"]) {
    await type(v, q);
    await runAfters(HISTORY_TYPING_MS);
  }
  assert.deepEqual(searches().map((c) => c[1]), [["a"]]);
  assert.equal(searches()[0][2].stale(), true, "the newer query makes the running one stale");
  held.get("a")();
  await settle();
  assert.deepEqual(searches().map((c) => c[1]), [["a"], ["ccc"]]);
  assert.equal(searches()[1][2].stale(), false);
  held.get("ccc")();
  await settle();
  assert.deepEqual(idsShown(v), [ID(3)]);
});

test("closing mid-search makes the running search stale and drops the waiting one", async () => {
  const held = heldSearches();
  const v = await open();
  await type(v, "a");
  await runAfters(HISTORY_TYPING_MS);
  await type(v, "bb");
  await runAfters(HISTORY_TYPING_MS);
  v.close();
  assert.equal(searches()[0][2].stale(), true);
  held.get("a")();
  await settle();
  assert.deepEqual(searches().map((c) => c[1]), [["a"]]);
});

test("the recent list is asked with a stale check too, false while it is the window's current ask", async () => {
  const v = await open();
  const [, opts] = fake.calls.find((c) => c[0] === "recent");
  assert.equal(opts.stale(), false);
  v.close();
  assert.equal(opts.stale(), true);
});

const PAGE_ROWS = 50;
const convs = (from, n, over = {}) => Array.from({ length: n }, (_, i) => conv(from + i, over));
const waiting = (n) => Array.from({ length: n }, (_, i) => ({ agent: "claude", path: `/rest/${i}.jsonl`, id: ID(9000 + i), mtime: 1 }));
const page = (list, rest) => ({ ...result(list, false), rest });
const mores = () => fake.calls.filter((c) => c[0] === "more");

test("a first page that shows fewer rows than a page is filled from the waiting logs until a page shows", async () => {
  fake.recent = async () => page([...convs(1, 20), ...convs(100, 30, { sidechain: true })], waiting(120));
  fake.more = async (held) => page(convs(200 + held.convs.length, 20), held.rest.slice(PAGE_ROWS));
  const v = await open();
  await until(() => v.hw.rows.length >= PAGE_ROWS, "the list filled to a page");
  await settle();
  assert.equal(v.hw.rows.length, 60);
  assert.deepEqual(mores().map((c) => [c[1].convs.length, c[1].rest.length]), [[50, 120], [70, 70]]);
  assert.equal(v.hw.held.rest.length, 20);
  assert.equal(v.hw.recent, v.hw.held, "the grown recent list is what an emptied field shows again");
  draw(v);
  assert.ok(state.texts.includes("60+"));
});

test("scrolling or stepping near the end reads one more page; far from the end reads nothing", async () => {
  fake.recent = async () => page(convs(1, PAGE_ROWS), waiting(70));
  fake.more = async (held) => page(convs(1000 + held.convs.length, PAGE_ROWS), held.rest.slice(PAGE_ROWS));
  const v = await open();
  assert.equal(mores().length, 0, "a full first page asks for nothing more");
  const h = v.historyHandlers();
  h.seen(12);
  h.wheel(mkcx());
  await settle();
  assert.equal(mores().length, 0);
  h.seen(PAGE_ROWS - 3);
  h.wheel(mkcx());
  await settle();
  assert.deepEqual([mores().length, v.hw.rows.length, v.hw.held.rest.length], [1, 100, 20]);
  assert.equal(v.hw.picked, ID(1), "the picked row stays");
  for (let i = 0; i < 95; i++) v.historyMove(1, mkcx());
  await settle();
  assert.deepEqual([mores().length, v.hw.rows.length, v.hw.held.rest.length], [2, 150, 0]);
  v.historyHandlers().seen(150);
  v.historyHandlers().wheel(mkcx());
  await settle();
  assert.equal(mores().length, 2, "nothing waits, nothing is asked");
  draw(v);
  assert.ok(state.texts.includes("150") && !state.texts.includes("150+"));
});

test("in a project's scope the waiting logs are read until a page of that project shows or none wait", async () => {
  fake.search = async () => page([conv(1), ...convs(2, PAGE_ROWS - 1, { cwd: "/w/fines" })], waiting(60));
  fake.more = async (held) => page([conv(500 + held.convs.length)], held.rest.slice(PAGE_ROWS));
  const v = await open({ projectId: "patrons", query: "talk" });
  assert.equal(mores().length, 0);
  v.historyHandlers().scope("one", mkcx());
  await until(() => !v.hw.held.rest.length, "every waiting log was read");
  await settle();
  assert.deepEqual([mores().length, v.hw.rows.length], [2, 3]);
});

test("a page that fails to read ends the list instead of being asked for again", async () => {
  fake.recent = async () => page(convs(1, 5), waiting(60));
  fake.more = async () => { throw new Error("gone"); };
  const v = await open();
  await settle();
  assert.deepEqual([mores().length, v.hw.rows.length, v.hw.held.rest.length], [1, 5, 0]);
});

test("a page that arrives after a new query was typed is dropped", async () => {
  let land;
  fake.recent = async () => page(convs(1, 5), waiting(60));
  fake.more = () => new Promise((r) => { land = () => r(page(convs(700, 5), [])); });
  fake.search = async () => page([conv(9)], []);
  const v = await open();
  await type(v, "talk");
  await runAfters(HISTORY_TYPING_MS);
  land();
  await until(() => v.hw.held?.words?.length === 1, "the typed search ran after the page");
  await settle();
  assert.deepEqual(idsShown(v), [ID(9)]);
  assert.equal(v.hw.recent.convs.length, 5, "the stale page did not grow the recent list");
});

test("opened by Search everywhere with a conversation's id: once the rows have it, that row is picked, scrolled to and previewed; later lists keep the usual first-row rule", async () => {
  fake.search = async () => result([conv(1), conv(2), conv(3)]);
  const v = await open({ query: "talk", pick: ID(3) });
  assert.equal(v.hw.picked, ID(3));
  assert.equal(v.hw.previewFor, ID(3));
  draw(v);
  assert.ok(state.texts.includes("first 3"), "its preview is shown");
  assert.equal(v.hw.want, null, "landed once");
  const w = await open({ query: "talk", pick: "nope" });
  assert.equal(w.hw.picked, ID(1), "an id not among the rows: the first row");
});

test("a change event that only repeats the query the window was opened with keeps the conversation to land on; a typed change drops it", async () => {
  fake.search = async () => result([conv(1)]);
  const v = await open({ query: "talk", pick: ID(5) });
  assert.equal(v.hw.want, ID(5), "not among the rows yet: still wanted");
  v.hw.input.fire("change", mkcx());
  assert.equal(v.hw.want, ID(5), "the prefill's own change event");
  await runAfters(HISTORY_TYPING_MS);
  assert.equal(v.hw.want, ID(5), "its search ran and still does not hold it");
  await type(v, "talk more");
  assert.equal(v.hw.want, null, "the owner typed: the landing is dropped");
});
