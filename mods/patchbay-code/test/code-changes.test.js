import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, reset, fakeCx, settle } from "./stubs/ui.mjs";

const { default: Code } = await import("../main.js");
const { uiOf } = await import("../lib.js");
const { changePopup } = await import("../ui/changes.js");
const PATH = "/r/src/A.java";
const TEXT = Array.from({ length: 100 }, (_, i) => `line ${i + 1}`).join("\n");
const DIFF = ["@@ -5 +5 @@", "-old 5", "+line 5", "@@ -40,0 +41,2 @@", "+line 41", "+line 42", "@@ -70,1 +72,0 @@", "-gone"].join("\n");
let status, newFileDiff;
beforeEach(() => {
  reset();
  status = " M src/A.java\0";
  newFileDiff = null;
  state.spaces = [{ id: "sp1", active: true }];
  state.props = { path: PATH, root: "/r", on: null, line: 1, token: "1-new", at: Date.now() };
  state.files[PATH] = TEXT;
  state.exec = async (cmd, args) => {
    if (args.includes("status")) return { code: 0, stdout: status };
    if (args.includes("diff")) return { code: 0, stdout: newFileDiff ?? (args.at(-1) === PATH && status.startsWith(" M") ? DIFF : "") };
    return { code: 1, stdout: "" };
  };
});
async function mount() {
  const tab = Object.create(Code.prototype), cx = fakeCx();
  tab.init({}, cx);
  await settle();
  tab.resize({ width: 900, height: 700 });
  return { tab, cx };
}
const line = (tab) => tab.code.value().slice(0, tab.code.selected_range().start).split("\n").length;
const key = (keystroke) => ({ keystroke, modifiers: {} });

test("a changed file shows its uncommitted changes against the last commit, read with git diff -U0 HEAD", async () => {
  const { tab } = await mount();
  assert.deepEqual(tab.changes.map((c) => [c.kind, c.line, c.count]), [["modified", 5, 1], ["added", 41, 2], ["deleted", 73, 0]]);
  assert.equal(tab.lineCount, 100);
  const diff = state.execs.find(([, args]) => args.includes("diff"));
  assert.deepEqual(diff[1].slice(-4), ["-U0", "HEAD", "--", PATH]);
  assert.equal(diff[2].cwd, "/r");
  tab.close();
});

test("a file git does not track yet is all added; a clean file and a file on another machine have no changes", async () => {
  status = "?? src/A.java\0";
  let { tab } = await mount();
  assert.deepEqual(tab.changes.map((c) => [c.kind, c.line, c.count]), [["added", 1, 100]]);
  tab.close();
  status = "";
  ({ tab } = await mount());
  assert.deepEqual(tab.changes, []);
  tab.close();
  status = " M src/A.java\0";
  state.props = { ...state.props, on: "mini" };
  state.execs = [];
  ({ tab } = await mount());
  assert.deepEqual(tab.changes, []);
  assert.equal(state.execs.some(([, args]) => args.includes("diff")), false);
  tab.close();
});

test("going to a change selects all its lines and the popup stands under them", async () => {
  const { tab, cx } = await mount();
  tab.showChange(1, cx);
  assert.equal(line(tab), 41);
  const { start, end } = tab.code.selected_range();
  assert.equal(tab.code.value().slice(start, end), "line 41\nline 42");
  const head = uiOf(null).size.head, row = 41 - tab.topLine;
  assert.equal(tab.change.y, head + (row + 1) * 18 + 18 + 2);
  assert.equal(tab.change.at, 1);
  assert.ok(tab.change.y > 36 && tab.change.y < 700);
  tab.close();
});

test("ctrl-alt-shift-down and up walk the changes from the caret without wrapping; escape closes the popup", async () => {
  const { tab, cx } = await mount();
  tab.keyDown(key("ctrl-alt-shift-down"), cx);
  assert.equal(tab.change.at, 0);
  tab.keyDown(key("ctrl-alt-shift-down"), cx);
  tab.keyDown(key("ctrl-alt-shift-down"), cx);
  assert.equal(tab.change.at, 2);
  tab.keyDown(key("ctrl-alt-shift-down"), cx);
  assert.equal(tab.change.at, 2);
  tab.keyDown(key("ctrl-alt-shift-up"), cx);
  assert.equal(tab.change.at, 1);
  tab.keyDown(key("escape"), cx);
  assert.equal(tab.change, null);
  tab.close();
});

test("roll back writes the last commit's lines over exactly the text that was read, so an agent's newer edit is never lost", async () => {
  const { tab, cx } = await mount();
  tab.showChange(0, cx);
  tab.rollbackChange(cx);
  await settle();
  const [path, text, expected] = state.writes[0];
  assert.equal(path, PATH);
  assert.equal(expected, TEXT);
  assert.equal(text.split("\n")[4], "old 5");
  assert.equal(tab.change, null);
  tab.close();
});

test("show diff asks the Git window to open on this file's local changes", async () => {
  const { tab, cx } = await mount();
  tab.showChange(0, cx);
  tab.showDiff(cx);
  const req = state.shared["patchbay.git.request"];
  assert.equal(req.dir, "/r");
  assert.equal(req.file, PATH);
  assert.ok(Number.isFinite(req.at));
  assert.equal(tab.change, null);
  tab.close();
});

test("a file that is new to git has no roll back, as taking out its added lines would empty it", async () => {
  status = "?? src/A.java\0";
  const { tab, cx } = await mount();
  tab.showChange(0, cx);
  assert.equal(tab.change.at, 0);
  tab.rollbackChange(cx);
  await settle();
  assert.equal(state.files[PATH], TEXT);
});

test("a new file already added to the index has no roll back either, though git gives its lines as an ordinary added hunk", async () => {
  status = "A  src/A.java\0";
  newFileDiff = ["diff --git a/src/A.java b/src/A.java", "new file mode 100644", "--- /dev/null", "+++ b/src/A.java", "@@ -0,0 +1,100 @@", "+line 1"].join("\n");
  const { tab, cx } = await mount();
  tab.showChange(0, cx);
  assert.equal(tab.change.at, 0);
  tab.rollbackChange(cx);
  await settle();
  assert.equal(state.files[PATH], TEXT);
  assert.deepEqual(state.writes, []);
  tab.close();
});

test("changes read for an older text never roll back a newer one, whose lines have moved", async () => {
  const { tab, cx } = await mount();
  tab.showChange(1, cx);
  tab.raw = `an agent's new line\n${TEXT}`;
  tab.rollbackChange(cx);
  await settle();
  assert.deepEqual(state.writes, []);
  tab.close();
});

test("git's own settings cannot widen a change with untouched lines or give converted text", async () => {
  const { tab } = await mount();
  const [, args] = state.execs.find(([, a]) => a.includes("diff"));
  assert.ok(args.includes("--inter-hunk-context=0"));
  assert.ok(args.includes("--no-textconv"));
  tab.close();
});

test("the popup offers the roll back button for a change in a committed file, and not for a file new to git", async () => {
  const buttons = async () => {
    const { tab, cx } = await mount();
    tab.showChange(0, cx);
    state.ids = [];
    changePopup(tab, uiOf(null));
    tab.close();
    return state.ids;
  };
  assert.ok((await buttons()).includes("code-change-undo"));
  status = "?? src/A.java\0";
  const ids = await buttons();
  assert.ok(ids.includes("code-change-diff"));
  assert.equal(ids.includes("code-change-undo"), false);
});
