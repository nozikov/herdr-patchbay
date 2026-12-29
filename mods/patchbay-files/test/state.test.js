import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, reset, mount, fakeCx, fakeExec, inSpace, shArgs, settle, gate, Files, installStorage } from "./helpers.mjs";

beforeEach(() => { reset(); installStorage(); });

const names = (list) => list.map((e) => e.name);
const many = (prefix, n, dir = false) => Array.from({ length: n }, (_, i) => ({ name: `${prefix}${String(i).padStart(4, "0")}`, dir }));

test("a folder lists directories first, then names by localeCompare", async () => {
  inSpace("/r");
  fakeExec({ dirs: { "/r": [{ name: "b.txt" }, { name: "zed", dir: true }, { name: "a.txt" }, { name: "app", dir: true }, { name: "Ab.txt" }] } });
  const { f } = mount();
  await settle();
  const list = f.entries.get("");
  assert.deepEqual(names(list), ["app", "zed", ...["Ab.txt", "a.txt", "b.txt"].sort((a, b) => a.localeCompare(b))]);
  assert.equal(f.limited, false);
});

test("one folder keeps 500 entries; the 501st sets limited", async () => {
  inSpace("/r");
  fakeExec({ dirs: { "/r": many("f", 500) } });
  const first = mount().f;
  await settle();
  assert.equal(first.entries.get("").length, 500);
  assert.equal(first.limited, false, "500 is not cut");
  fakeExec({ dirs: { "/r": many("f", 501) } });
  const second = mount().f;
  await settle();
  assert.equal(second.entries.get("").length, 500);
  assert.equal(second.limited, true);
});

test("all folders together stop at 5000 entries with limited", async () => {
  inSpace("/r");
  const dirs = { "/r": [...many("d", 10, true), ...many("f", 490)] };
  for (let i = 0; i < 10; i++) dirs[`/r/d${String(i).padStart(4, "0")}`] = many("x", 500);
  fakeExec({ dirs });
  const cx = fakeCx();
  const { f } = mount(cx);
  await settle();
  assert.equal(f.limited, false, "500 in the root alone is fine");
  for (let i = 0; i < 10; i++) f.folders.add(`d${String(i).padStart(4, "0")}`);
  f.loading = false;
  f.refresh(cx);
  await settle();
  const total = [...f.entries.values()].reduce((n, e) => n + e.length, 0);
  assert.equal(total, 5000);
  assert.equal(f.entries.get("d0009").length, 0, "the tenth folder gets nothing");
  assert.equal(f.limited, true);
});

test("a list that arrives after its folder was collapsed or the context changed is dropped", async () => {
  inSpace("/r");
  const late = gate();
  fakeExec({ dirs: { "/r": [], "/r/a": () => late.promise } });
  const cx = fakeCx();
  const { f } = mount(cx);
  await settle();
  f.toggle("a", cx);
  f.folders.delete("a");
  late.open([{ name: "x" }]);
  await settle();
  assert.equal(f.entries.has("a"), false, "collapsed while read");
  const gone = gate();
  fakeExec({ dirs: { "/r": [], "/r/b": () => gone.promise } });
  f.toggle("b", cx);
  inSpace("/other");
  gone.open([{ name: "y" }]);
  await settle();
  assert.equal(f.entries.has("b"), false, "context changed while read");
  assert.equal(f.error, null);
});

test("collapsing a drops a and a/b and their entries, not ab", async () => {
  inSpace("/r");
  const listing = { "/r": [{ name: "a", dir: true }, { name: "ab", dir: true }], "/r/a": [{ name: "b", dir: true }], "/r/a/b": [{ name: "f" }], "/r/ab": [{ name: "g" }] };
  fakeExec({ dirs: listing });
  const cx = fakeCx();
  const { f } = mount(cx);
  await settle();
  for (const p of ["a", "a/b", "ab"]) { f.toggle(p, cx); await settle(); }
  assert.deepEqual([...f.folders], ["a", "a/b", "ab"]);
  assert.ok(f.entries.has("a/b") && f.entries.has("ab"));
  f.toggle("a", cx);
  assert.deepEqual([...f.folders], ["ab"]);
  assert.deepEqual([...f.entries.keys()].sort(), ["", "ab"]);
});

test("expanding loads once: pending blocks a second load while the first is running", async () => {
  inSpace("/r");
  const late = gate();
  fakeExec({ dirs: { "/r": [], "/r/x": () => late.promise } });
  const cx = fakeCx();
  const { f } = mount(cx);
  await settle();
  f.toggle("x", cx);
  assert.ok(f.pending.has("x"));
  f.toggle("x", cx);
  f.toggle("x", cx);
  assert.equal(shArgs().filter((p) => p === "/r/x").length, 1);
  late.open([{ name: "k" }]);
  await settle();
  assert.equal(f.pending.has("x"), false);
  assert.deepEqual(names(f.entries.get("x")), ["k"]);
  f.toggle("x", cx);
  f.toggle("x", cx);
  assert.equal(shArgs().filter((p) => p === "/r/x").length, 2, "collapsing dropped its entries, so a new expand reads again");
});

test("a failed load sets error for the current context only", async () => {
  inSpace("/r");
  fakeExec({ dirs: { "/r": [], "/r/x": { fail: "denied" } } });
  const cx = fakeCx();
  const { f } = mount(cx);
  await settle();
  f.toggle("x", cx);
  await settle();
  assert.deepEqual(f.error, { message: "denied" });
  assert.equal(f.pending.has("x"), false);
  f.error = null;
  const late = gate();
  fakeExec({ dirs: { "/r/y": () => late.promise } });
  f.toggle("y", cx);
  inSpace("/other");
  late.open(new Error("late failure"));
  await settle();
  assert.equal(f.error, null, "the context moved on");
});

test("a context change saves and restores only expanded folders", async () => {
  inSpace("/r");
  fakeExec({ dirs: { "/r": [], "/s": [] } });
  const { f, cx } = mount();
  await settle();
  const oldKey = f.context.key;
  f.folders.add("a");
  f.marks = { "/r/q": "M" };
  f.pending.add("q");
  inSpace("/s");
  f.refresh(cx);
  assert.deepEqual(f.saved.get(oldKey), { folders: new Set(["a"]) });
  assert.equal(f.context.cwd, "/s");
  assert.equal(f.root, "/s");
  assert.equal(f.entries.size, 0);
  assert.equal(f.pending.size, 0);
  assert.deepEqual(f.marks, {});
  assert.equal(f.folders.size, 0);
  await settle();
  inSpace("/r");
  f.refresh(cx);
  assert.deepEqual([...f.folders], ["a"]);
  assert.deepEqual(state.reads, [], "the tree never reads a file body");
});

test("with no cwd nothing is listed", async () => {
  fakeExec({ dirs: { "/r": [] } });
  const { f } = mount();
  await settle();
  assert.equal(state.execs.length, 0);
  assert.equal(f.loading, false);
  assert.equal(f.context.cwd, undefined);
});

const STATUS = ["?? new.txt", "A  a.txt", "AM am.txt", " M m.txt", "M  m2.txt", "UU u.txt", "DU du.txt", " D d.txt", "DD dd.txt", "MD md.txt", "UA ua.txt", "AD ad.txt", "UD ud.txt", "R  r.txt", "!! i.txt"];

test("git marks: ?? or any A is A, else any U is U, else any D is D, else M; keys are top/path", async () => {
  inSpace("/r");
  fakeExec({ dirs: { "/r": [] }, gitTop: "/top", gitStatus: `${STATUS.join("\0")}\0` });
  const { f } = mount();
  await settle();
  assert.deepEqual(f.marks, {
    "/top/new.txt": "A", "/top/a.txt": "A", "/top/am.txt": "A", "/top/m.txt": "M", "/top/m2.txt": "M", "/top/u.txt": "U",
    "/top/du.txt": "U", "/top/d.txt": "D", "/top/dd.txt": "D", "/top/md.txt": "D", "/top/ua.txt": "A", "/top/ad.txt": "A",
    "/top/ud.txt": "U", "/top/r.txt": "M", "/top/i.txt": "M",
  });
});

test("git marks: at most 5000, a failing status leaves none, a failing rev-parse skips status", async () => {
  inSpace("/r");
  fakeExec({ dirs: { "/r": [] }, gitTop: "/top", gitStatus: Array.from({ length: 5001 }, (_, i) => `?? f${i}`).join("\0") });
  const big = mount().f;
  await settle();
  assert.equal(Object.keys(big.marks).length, 5000);
  fakeExec({ dirs: { "/r": [] }, gitTop: "/top", gitStatus: "?? a", gitStatusCode: 128 });
  const failed = mount().f;
  await settle();
  assert.deepEqual(failed.marks, {});
  assert.equal(failed.error, null);
  fakeExec({ dirs: { "/r": [] }, gitTop: "/top", gitStatus: new Error("spawn") });
  const thrown = mount().f;
  await settle();
  assert.deepEqual(thrown.marks, {});
  state.execs = [];
  fakeExec({ dirs: { "/r": [] }, gitTop: null, gitStatus: "?? a" });
  const none = mount().f;
  await settle();
  assert.deepEqual(none.marks, {});
  assert.equal(state.execs.filter((e) => e[0] === "git").length, 1, "only rev-parse ran");
});

test("git status writes nothing under .git (no optional locks, no fsmonitor), or the folder watch would refresh again; both git lines run in the folder on its machine", async () => {
  inSpace("/r", { machine: "box" });
  fakeExec({ dirs: { "/r": [] }, gitTop: "/top", gitStatus: "" });
  mount();
  await settle();
  const git = state.execs.filter((e) => e[0] === "git");
  assert.deepEqual(git, [
    ["git", ["rev-parse", "--show-toplevel"], { cwd: "/r", on: "box" }],
    ["git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"], { cwd: "/r", on: "box" }],
  ]);
});

const hiddenLayout = () => ({ id: "root", children: [{ id: "panel", hidden: true }, { id: "panel-body", children: [{ id: "files" }] }] });

test("refreshShown with the panel hidden sets missed and loads nothing; render once shown loads once and publishes", async () => {
  inSpace("/r");
  fakeExec({ dirs: { "/r": [] } });
  const cx = fakeCx();
  const { f } = mount(cx);
  await settle();
  state.execs = []; state.layout = hiddenLayout();
  f.refreshShown(cx);
  await settle();
  assert.equal(f.missed, true);
  assert.equal(state.execs.length, 0);
  f.render(cx);
  assert.equal(state.execs.length, 0, "still hidden");
  state.layout = { id: "root", children: [{ id: "panel", hidden: false }, { id: "panel-body", active: "files", children: [{ id: "files" }] }] };
  f.render(cx);
  await settle();
  assert.equal(f.missed, false);
  assert.equal(shArgs().length, 1);
  assert.equal(state.shared["patchbay.files.debug"].panelHidden, false, "the debug key is published");
  f.render(cx);
  await settle();
  assert.equal(shArgs().length, 1, "only once");
  f.missed = false;
  state.layout = { id: "root", children: [{ id: "panel" }, { id: "panel-body", active: "changes", children: [{ id: "files" }, { id: "changes" }] }] };
  f.refreshShown(cx);
  assert.equal(f.missed, true, "another child on top hides it too");
});

test("a window the owner cannot see does not rescan the tree on the timer; it rescans once it is seen again", async () => {
  inSpace("/r");
  fakeExec({ dirs: { "/r": [] } });
  const cx = fakeCx();
  const { f } = mount(cx);
  await settle();
  state.execs = [];
  state.layout = { id: "root", children: [{ id: "panel", hidden: false }, { id: "panel-body", active: "files", children: [{ id: "files" }] }] };
  state.window = { visible: false };
  f.refreshShown(cx);
  await settle();
  assert.equal(f.missed, true);
  assert.equal(state.execs.length, 0);
  state.window = { visible: true };
  f.render(cx);
  await settle();
  assert.equal(f.missed, false);
  assert.equal(shArgs().length, 1);
  state.window = null;
});

test("the folder watch: one per root, none for a remote folder, a wake refreshes, an error clears it", async () => {
  inSpace("/r");
  fakeExec({ dirs: { "/r": [] } });
  const cx = fakeCx();
  const wake = gate();
  let calls = 0;
  const { f } = mount(cx);
  state.watchFolder = (root) => { calls++; assert.equal(root, "/r"); return calls === 1 ? wake.promise : new Promise(() => {}); };
  f.watched = null; f.loading = false;
  f.refresh(cx);
  await settle();
  assert.equal(calls, 1);
  assert.equal(f.watched, "/r");
  f.loading = false;
  f.refresh(cx);
  await settle();
  assert.equal(calls, 1, "same root: no second watch");
  const before = shArgs().length;
  f.loading = false;
  wake.open();
  await settle();
  assert.equal(calls, 2, "after a wake the watch starts again");
  assert.ok(shArgs().length > before, "and the tree was read again");
  reset(); inSpace("/r", { machine: "box" });
  fakeExec({ dirs: { "/r": [] } });
  const remote = mount().f;
  state.watchFolder = () => { throw new Error("no watch for a remote folder"); };
  await settle();
  assert.equal(remote.watched, null);
  reset(); inSpace("/r");
  fakeExec({ dirs: { "/r": [] } });
  const broken = mount().f;
  state.watchFolder = async () => { throw new Error("gone"); };
  broken.watched = null; broken.loading = false;
  broken.refresh(fakeCx());
  await settle();
  assert.equal(broken.watched, null);
});

test("init keeps the tree refresh timer, which also takes an open request a redraw and the wake command missed, and the command loop", async () => {
  inSpace("/r");
  fakeExec({ dirs: { "/r": [] } });
  const { f, cx } = mount();
  assert.deepEqual(state.timers, [["every", 10000]]);
  assert.ok(cx.pending.length >= 1);
  assert.ok(f.saved instanceof Map && f.entries instanceof Map && f.folders instanceof Set && f.pending.size === 0);
  assert.equal(typeof f.boot, "number");
  assert.equal(f.h, cx.focus_handle());
  await settle();
  state.execs = []; state.layout = hiddenLayout();
  cx.timerFns[0](cx);
  assert.equal(f.missed, true);
});

test("the command loop waits at most 5 s per round, so a reload's old build ends at its next cx use; it keeps one pending command, ignores open and view, answers focus", async () => {
  inSpace("/r");
  fakeExec({ dirs: { "/r": [] } });
  const cx = fakeCx(), first = gate(), queue = ["open", "view", "focus"];
  let asked = 0, slept = 0;
  cx.sleep = (ms) => { cx.sleeps.push(ms); return ++slept <= 2 ? Promise.resolve(undefined) : new Promise(() => {}); };
  state.watchFolder = () => new Promise(() => {});
  state.nextCommand = () => { asked++; return (asked === 1 && first.promise) || (queue.length ? Promise.resolve(queue.shift()) : new Promise(() => {})); };
  const f = Object.create(Files.prototype);
  Files.prototype.init.call(f, {}, cx);
  f.view = "preview";
  await settle();
  assert.deepEqual(cx.sleeps, [5000, 5000, 5000], "a timeout just goes round again");
  assert.equal(asked, 1, "the one pending command is kept across the timeouts");
  const base = cx.notified;
  first.open("focus");
  await settle();
  assert.equal(f.h.focused, 2, "both focus commands answered");
  assert.equal(f.view, "preview", "view is a debug command, off");
  assert.deepEqual(state.sets.filter(([k]) => k === "patchbay.files.open"), [], "open is a debug command, off");
  assert.equal(cx.notified, base + 4, "every command notifies");
});

test("Esc: the work-view's active child, else its first child, picks where the keyboard goes; no work-view means left", () => {
  const cx = fakeCx();
  const esc = (workView) => {
    state.layout = workView === undefined ? null : { id: "root", children: [{ id: "work-view", ...workView }, { id: "panel" }] };
    state.keyDown = []; state.runs = [];
    mount(cx).f.render(cx);
    state.keyDown[0]({ keystroke: "escape" }, cx);
    return state.runs.map(([name]) => name);
  };
  const chat = ["layout.hide", "patchbay-chat.focus"], left = ["pane.go", "layout.hide"];
  assert.deepEqual(esc({ active: "chat", children: [{ id: "main" }] }), chat);
  assert.deepEqual(esc({ children: [{ id: "chat" }, { id: "main" }] }), chat, "no active: the first child");
  assert.deepEqual(esc({ active: 3, children: [{ id: "chat" }] }), chat, "a non-string active is ignored");
  assert.deepEqual(esc({ active: "main", children: [{ id: "chat" }] }), left);
  assert.deepEqual(esc({}), left, "no children");
  assert.deepEqual(esc(undefined), left, "no layout");
});

test("search everywhere, the Git window, settings and document links still open a file: their request becomes a code tab, once", async () => {
  inSpace("/r");
  fakeExec({ dirs: { "/r": [] } });
  const { f, cx } = mount();
  await settle();
  state.shared["patchbay.files.open"] = { path: "/r/src/A.java", line: 7, at: Date.now() };
  const timers = cx.timerFns.length;
  f.render(cx);
  assert.deepEqual(state.timers.slice(timers), [["after", 0]], "the redraw that a posted request brings takes it on the next turn, not from inside render");
  cx.timerFns.at(-1)(cx);
  const tabs = Object.values(state.shared["patchbay.code.tabs"] ?? {});
  assert.deepEqual(tabs.map((e) => [e.path, e.root]), [["/r/src/A.java", "/r"]]);
  assert.equal(state.shared["patchbay.files.open"].taken, true);
  f.render(cx);
  assert.equal(cx.timerFns.length, timers + 1, "a request already taken sets nothing");
  cx.timerFns[0](cx);
  assert.equal(Object.keys(state.shared["patchbay.code.tabs"]).length, 1);
  assert.equal(f.openSeen > 0, true);
});

test("a request posted while the panel is hidden, so not redrawn, is taken by the wake command the poster sends", async () => {
  inSpace("/r");
  fakeExec({ dirs: { "/r": [] } });
  const cx = fakeCx(), queue = ["take-open"];
  state.watchFolder = () => new Promise(() => {});
  state.nextCommand = () => (queue.length ? Promise.resolve(queue.shift()) : new Promise(() => {}));
  state.shared["patchbay.files.open"] = { path: "/r/src/B.java", at: Date.now() };
  const f = Object.create(Files.prototype);
  Files.prototype.init.call(f, {}, cx);
  await settle();
  assert.deepEqual(Object.values(state.shared["patchbay.code.tabs"] ?? {}).map((e) => e.path), ["/r/src/B.java"]);
  assert.equal(state.shared["patchbay.files.open"].taken, true);
});

test("a file outside the tree's project opens with its own folder as the root", async () => {
  inSpace("/r");
  fakeExec({ dirs: { "/r": [] } });
  const { cx } = mount();
  await settle();
  state.shared["patchbay.files.open"] = { path: "/elsewhere/notes/a.md", at: Date.now() };
  cx.timerFns[0](cx);
  assert.deepEqual(Object.values(state.shared["patchbay.code.tabs"]).map((e) => e.root), ["/elsewhere/notes"]);
});
