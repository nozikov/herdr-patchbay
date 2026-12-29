import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, reset, files, fakeCx, paint, byId, all, kids, arg, text } from "./helpers.mjs";

beforeEach(() => {
  reset();
  state.shared["patchbay.ui"] = { color: { done: "C.done", wait: "C.wait", run: "C.run", raise: "C.raise", fg: "C.fg", fg2: "C.fg2", fg3: "C.fg3", acc: "C.acc", unread: "C.unread", sel: "C.sel" },
    size: { row: 31, r: 9, head: 38, icon: 15, rBox: 11 } };
});

const treeOf = (f) => byId(paint(f), "files-tree");
const rowsOf = (f) => all(treeOf(f), (n) => n.id?.startsWith("file-"));
const tree = (over) => Object.assign(files(null, null, null), over);
const ICON = (name) => `mods/patchbay-files/icons/${name}.svg`;

test("a row: id, height, indentation by depth, chevron by open or closed, folder or file icon, name", () => {
  const f = tree({ entries: new Map([["", [{ name: "d", dir: true }, { name: "c", dir: true }, { name: "a.txt" }]], ["d", [{ name: "x", dir: true }]], ["d/x", [{ name: "deep.txt" }]]]),
    folders: new Set(["d", "d/x"]), marks: {} });
  const rows = rowsOf(f);
  assert.deepEqual(rows.map((n) => n.id), ["file-d", "file-d/x", "file-d/x/deep.txt", "file-c", "file-a.txt"]);
  assert.deepEqual(rows.map((n) => arg(n, "pl")), [8, 26, 44, 8, 8]);
  assert.deepEqual(rows.map((n) => arg(n, "h")), [31, 31, 31, 31, 31]);
  assert.equal(arg(rows[0], "rounded"), 9);
  const icons = (n) => kids(n).filter((k) => k.kind === "svg").map((k) => k.args[0]);
  assert.deepEqual(icons(rows[0]), [ICON("chevron-down"), ICON("folder")], "open folder");
  assert.deepEqual(icons(rows[3]), [ICON("chevron-right"), ICON("folder")], "closed folder");
  assert.deepEqual(icons(rows[4]), [ICON("file")], "a file has no chevron");
  assert.equal(kids(rows[4])[0].kind, "div", "a spacer where the chevron would be");
  assert.equal(arg(kids(rows[0])[0], "text_color"), "C.fg3");
  assert.equal(arg(kids(rows[0])[1], "text_color"), "C.fg2");
  assert.equal(text(kids(rows[4])[2]), "a.txt");
  assert.equal(kids(rows[4]).length, 3, "no mark, no badge");
});

test("the tree row of the open file has bg C.sel", () => {
  state.spaces = [{ active: true, id: "sp", folder: "/r" }];
  state.focused = { pane: "p1", tab: "t1", terminal: null, cwd: null };
  state.panes = [{ pane: "p1", tab: "t1", mod: "patchbay-code", terminal: null, cwd: null }];
  state.shared["patchbay.code.tabs"] = { p1: { path: "/r/a.txt", root: "/r", on: null, space: "sp", tab: "t1" } };
  const f = tree({ entries: new Map([["", [{ name: "a.txt" }, { name: "b.txt" }]]]), marks: {} });
  const [a, b] = rowsOf(f);
  assert.equal(arg(a, "bg"), "C.sel");
  assert.equal(arg(b, "bg"), undefined);
});

test("as in IDEA, a git mark is the name's colour, no badge: M unread, A done, U wait, D fg3, unchanged fg", () => {
  const entries = ["a", "d", "u", "m", "x"].map((name) => ({ name }));
  const f = tree({ entries: new Map([["", entries]]), marks: { "/r/a": "A", "/r/d": "D", "/r/u": "U", "/r/m": "M" } });
  const names = rowsOf(f).map((n) => { const k = kids(n); return [k.length, text(k[2]), arg(k[2], "text_color")]; });
  assert.deepEqual(names, [[3, "a", "C.done"], [3, "d", "C.fg3"], [3, "u", "C.wait"], [3, "m", "C.unread"], [3, "x", "C.fg"]]);
});

test("a click toggles a folder or opens a code tab on the tree's machine in the active space", () => {
  state.spaces = [{ id: "sp1", active: true, folder: "/r", machine: "box" }];
  const f = tree({ entries: new Map([["", [{ name: "d", dir: true }, { name: "a.txt" }]]]), on: "box" });
  const toggled = [];
  f.toggle = (p) => toggled.push(p);
  const [dir, file] = rowsOf(f);
  arg(dir, "on_click")({}, {});
  arg(file, "on_click")({}, fakeCx());
  assert.deepEqual(toggled, ["d"]);
  assert.equal(state.runs[0]?.[0], "tab.new");
  const args = state.runs[0][1];
  assert.deepEqual({ ...args.props, token: null, at: null }, { path: "/r/a.txt", root: "/r", on: "box", line: null, token: null, at: null });
  assert.equal(args.space, "sp1");
  assert.ok(byId(paint(f), "files-tree"), "the tree stays visible");
  arg(file, "on_click")({}, fakeCx());
  assert.equal(state.runs.length, 1, "a second click before first render does not duplicate the tab");
});

test("rows stop below depth 40 and at 5000", () => {
  const chain = new Map([["", [{ name: "d0", dir: true }]]]), open = new Set();
  let path = "";
  for (let i = 0; i < 45; i++) {
    path = path ? `${path}/d${i}` : "d0";
    open.add(path);
    chain.set(path, [{ name: `d${i + 1}`, dir: true }]);
  }
  assert.equal(rowsOf(tree({ entries: chain, folders: open, marks: {} })).length, 41);
  const flat = Array.from({ length: 6000 }, (_, i) => ({ name: `f${i}` }));
  assert.equal(rowsOf(tree({ entries: new Map([["", flat]]), marks: {} })).length, 5000);
});

const emptyLine = (over) => text(treeOf(tree({ entries: new Map(), marks: {}, ...over })));

test("the empty-state line: error message, else cannot list, loading, no files, no folder", () => {
  assert.equal(emptyLine({ error: { message: "boom" }, loading: true }), "boom");
  assert.equal(emptyLine({ error: { message: "" } }), "Cannot list this folder");
  assert.equal(emptyLine({ loading: true }), "Loading files…");
  assert.equal(emptyLine({}), "No files");
  assert.equal(emptyLine({ root: undefined }), "No folder");
  assert.equal(emptyLine({ root: "" }), "No folder");
});

test("the empty-state line shows for an error beside rows, not for rows alone; limited adds its line", () => {
  const entries = new Map([["", [{ name: "a" }]]]);
  assert.equal(text(treeOf(tree({ entries, marks: {} }))), "a");
  assert.equal(text(treeOf(tree({ entries, marks: {}, error: { message: "boom" } }))), "aboom");
  assert.equal(text(treeOf(tree({ entries, marks: {}, limited: true }))), "aFile list limited to 500 entries per folder and 5,000 total");
  assert.equal(emptyLine({ limited: true }), "No filesFile list limited to 500 entries per folder and 5,000 total");
});

const header = (f) => {
  const root = paint(f);
  const where = all(root, (n) => n.calls.some(([m]) => m === "text_right"))[0];
  return { root, where: text(where) };
};

test("the header always shows Files and the root folder without a back button or file switch", () => {
  assert.equal(header(tree({ root: "/work/proj" })).where, "proj");
  assert.equal(header(tree({ root: "C:\\work\\win" })).where, "win");
  assert.equal(header(tree({ root: undefined })).where, "");
  const f = Object.assign(tree({}), { file: { abs: "/r/a.md" }, view: "preview", parts: [{ type: "md", text: "# T" }] });
  const root = paint(f);
  assert.ok(byId(root, "files-tree"));
  assert.equal(byId(root, "files-back"), null);
  assert.equal(byId(root, "files-view"), null);
  assert.equal(text(all(root, n => n.calls.some(([m]) => m === "font_semibold"))[0]), "Files");
  assert.equal(arg(all(root, n => n.calls.some(([m]) => m === "border_b"))[0], "h"), 38);
});
