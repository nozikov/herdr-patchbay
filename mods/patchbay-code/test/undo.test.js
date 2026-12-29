import "./stubs/hooks.mjs";
import { test, beforeEach, mock } from "node:test";
import assert from "node:assert/strict";
import { state, reset, fakeCx, settle, nodeOf } from "./stubs/ui.mjs";

const { default: Code } = await import("../main.js");
const { uiOf } = await import("../lib.js");
const { loadTab } = await import("../load.js");
const { UNDO_MS } = await import("../undo.js");
const { undoLine } = await import("../ui/undo-line.js");
const { placeBeside } = await import("../ui/changes.js");
const { cancelledLines } = await import("../lib/changes.js");
const PATH = "/r/src/A.java";
const AGENT = "an agent's newer line\r\n";
const TEXT = ["one\r", "agent 2\r", "three\r", "agent 4", "agent 5\r", "six\r", "", ""].join("\n");
const DIFF = ["@@ -2 +2 @@", "-old 2\r", "+agent 2\r", "@@ -3,0 +4,2 @@", "+agent 4", "+agent 5\r", "@@ -5,1 +6,0 @@", "-gone\r"].join("\n");

beforeEach(() => {
  mock.timers.reset();
  reset();
  state.record = true;
  state.spaces = [{ id: "sp1", active: true }];
  state.props = { path: PATH, root: "/r", on: null, line: 1, token: "1-new", at: Date.now() };
  state.files[PATH] = TEXT;
  state.exec = async (_cmd, args) => {
    if (args.includes("status")) return { code: 0, stdout: " M src/A.java\0" };
    return { code: 0, stdout: args.includes("diff") ? DIFF : "" };
  };
});

async function mount() {
  const tab = Object.create(Code.prototype), cx = fakeCx();
  tab.init({}, cx);
  await settle();
  tab.resize({ width: 900, height: 700 });
  return { tab, cx, tick: () => cx.timerFns[0](cx) };
}

async function rolledBack(at) {
  const mounted = await mount(), { tab, cx } = mounted;
  tab.showChange(at, cx);
  const popup = tab.change;
  tab.rollbackChange(cx);
  await settle();
  return { ...mounted, popup, rolled: state.files[PATH] };
}

async function pressUndo({ tab, cx }) {
  tab.undoRollback(cx);
  await settle();
}

function drawn(tab, lang = "en") {
  const words = [], ids = [];
  const walk = (x) => {
    if (typeof x === "string") words.push(x);
    if (Array.isArray(x)) x.forEach(walk);
    if (!x?.calls) return;
    if (x.id) ids.push(x.id);
    for (const [name, args] of x.calls) if (name === "child" || name === "children") args.forEach(walk);
  };
  const line = undoLine(tab, uiOf({ lang }));
  if (line) walk(nodeOf(line));
  return { words, ids };
}

test("after a roll back a line with the way back stands where the popup stood, in both languages", async () => {
  const { tab, popup } = await rolledBack(0);
  assert.deepEqual([tab.undo.x, tab.undo.y, tab.undo.width], [popup.x, popup.y, popup.width]);
  assert.deepEqual(drawn(tab, "ru").words, ["Изменение отменено", "Вернуть"]);
  assert.deepEqual(drawn(tab, "en").words, ["Change rolled back", "Undo"]);
  tab.close();
});

test("a roll back that did not happen offers nothing to undo", async () => {
  const { tab, cx } = await mount();
  tab.showChange(0, cx);
  state.writeFails = true;
  tab.rollbackChange(cx);
  await settle();
  assert.equal(tab.undo, null);
  assert.equal(undoLine(tab, uiOf(null)), null);
  tab.close();
});

test("the line goes after ten seconds, and not a moment earlier", async () => {
  mock.timers.enable({ apis: ["Date"], now: 1000 });
  const { tab, tick } = await rolledBack(0);
  assert.equal(UNDO_MS, 10000);
  mock.timers.tick(UNDO_MS - 1);
  tick();
  assert.ok(tab.undo);
  mock.timers.tick(1);
  tick();
  assert.equal(tab.undo, null);
  tab.close();
});

test("the pointer over the line keeps it, and the ten seconds start anew when it leaves", async () => {
  mock.timers.enable({ apis: ["Date"], now: 1000 });
  const { tab, tick } = await rolledBack(0);
  tab.holdUndo(true);
  mock.timers.tick(UNDO_MS * 5);
  tick();
  assert.ok(tab.undo);
  tab.holdUndo(false);
  mock.timers.tick(UNDO_MS - 1);
  tick();
  assert.ok(tab.undo);
  mock.timers.tick(1);
  tick();
  assert.equal(tab.undo, null);
  tab.close();
});

for (const [at, kind] of ["modified", "added", "deleted"].entries()) {
  test(`undo brings back a ${kind} change byte for byte, with mixed line ends and the empty last line`, async () => {
    const mounted = await rolledBack(at);
    assert.notEqual(mounted.rolled, TEXT);
    await pressUndo(mounted);
    assert.deepEqual(Buffer.from(state.files[PATH]), Buffer.from(TEXT));
    assert.equal(mounted.tab.undo, null);
    mounted.tab.close();
  });
}

test("a file someone changed after the roll back is left alone, and the cancelled lines can be copied", async () => {
  mock.timers.enable({ apis: ["Date"], now: 1000 });
  const mounted = await rolledBack(1), { tab, cx, tick } = mounted;
  state.files[PATH] = AGENT + mounted.rolled;
  await pressUndo(mounted);
  assert.equal(state.files[PATH], AGENT + mounted.rolled);
  assert.deepEqual(drawn(tab, "ru").words, ["Файл уже изменился, вернуть нельзя", "Копировать строки"]);
  mock.timers.tick(UNDO_MS * 5);
  tick();
  assert.ok(tab.undo, "the refusal waits to be read");
  tab.copyCancelled(cx);
  assert.deepEqual(cx.clipboard, ["agent 4\nagent 5\r"]);
  assert.ok(drawn(tab, "ru").words.includes("Скопировано"));
  tab.dismissUndo(cx);
  assert.equal(tab.undo, null);
  tab.close();
});

test("a file taken away after the roll back is not made again", async () => {
  const mounted = await rolledBack(0);
  delete state.files[PATH];
  await pressUndo(mounted);
  assert.equal(PATH in state.files, false);
  assert.equal(mounted.tab.undo.state, "changed");
  mounted.tab.close();
});

test("a cancelled deletion has no lines to copy, so the refusal offers none", async () => {
  const mounted = await rolledBack(2);
  state.files[PATH] = AGENT;
  await pressUndo(mounted);
  const { ids } = drawn(mounted.tab);
  assert.equal(ids.includes("code-undo-copy"), false);
  assert.ok(ids.includes("code-undo-close"));
  mounted.tab.close();
});

test("a write that fails on an untouched file is not blamed on somebody's change", async () => {
  const mounted = await rolledBack(0);
  state.writeFails = true;
  await pressUndo(mounted);
  assert.equal(state.files[PATH], mounted.rolled);
  assert.equal(drawn(mounted.tab, "ru").words[0], "Вернуть не получилось");
  mounted.tab.close();
});

test("a second press while the first is on its way ends the same as one", async () => {
  const mounted = await rolledBack(0), { tab, cx } = mounted;
  tab.undoRollback(cx);
  tab.undoRollback(cx);
  await settle();
  assert.equal(state.files[PATH], TEXT);
  assert.equal(tab.undo, null);
  tab.close();
});

test("a refusal that comes after the ten seconds is still told", async () => {
  mock.timers.enable({ apis: ["Date"], now: 1000 });
  const { tab, cx, tick } = await rolledBack(0);
  state.files[PATH] = AGENT;
  tab.undoRollback(cx);
  mock.timers.tick(UNDO_MS);
  tick();
  await settle();
  assert.equal(tab.undo.state, "changed");
  tab.close();
});

test("of several roll backs in a row only the last is offered, and undoing it keeps the earlier ones", async () => {
  const { tab, cx, rolled } = await rolledBack(1);
  state.exec = async (_cmd, args) => ({ code: 0, stdout: args.includes("status") ? " M src/A.java\0" : "@@ -2 +2 @@\n-old 2\r\n+agent 2\r" });
  await loadTab(tab, cx);
  tab.showChange(0, cx);
  tab.rollbackChange(cx);
  await settle();
  assert.match(state.files[PATH], /old 2/);
  await pressUndo({ tab, cx });
  assert.equal(state.files[PATH], rolled);
  assert.equal(tab.undo, null);
  tab.close();
});

test("closing the tab during an undo neither breaks the file nor draws on the closed tab", async () => {
  const { tab, cx } = await rolledBack(0);
  tab.undoRollback(cx);
  tab.close();
  const notified = cx.notified;
  await settle();
  assert.equal(state.files[PATH], TEXT);
  assert.equal(cx.notified, notified);
});

test("a tab opened anew, as after a reload of the mod, starts with nothing to undo and leaves the file as it is", async () => {
  const { tab, rolled } = await rolledBack(0);
  tab.close();
  const again = await mount();
  assert.equal(again.tab.undo, null);
  await pressUndo(again);
  assert.equal(state.files[PATH], rolled);
  again.tab.close();
});

test("the popup of another change does not cover the line: it moves beside the popup and stays there when that closes", async () => {
  const { tab, cx } = await rolledBack(0);
  tab.showChange(1, cx);
  const { y } = tab.undo;
  assert.ok(y >= tab.change.y + 32 || y + 30 <= tab.change.y);
  tab.closeChange(cx);
  assert.equal(tab.undo.y, y);
  tab.close();
});

test("beside a popup is under it, over it when there is no room below, and always inside the tab", () => {
  const area = { width: 900, height: 700 };
  assert.equal(placeBeside(100, 80, 30, area), 182);
  assert.equal(placeBeside(600, 80, 30, area), 568);
  assert.equal(placeBeside(12, 680, 30, area), 658);
});

test("the cancelled lines are those the roll back took out of the file", () => {
  assert.equal(cancelledLines("a\nb\nc\nd", { line: 2, count: 2 }), "b\nc");
  assert.equal(cancelledLines("a\nb", { line: 2, count: 0 }), "");
});
