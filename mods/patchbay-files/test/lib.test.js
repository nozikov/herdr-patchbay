import { test } from "node:test";
import assert from "node:assert/strict";
import { absOf, shownPath, uiOf, FALLBACK, hiddenIn, escRuns, layoutNode, workViewActive, capEntries, markOf, marksFrom, emptyKey } from "../lib.js";
import { tokens } from "../../patchbay/lib/tokens.js";
import { tabsUi } from "../../patchbay/lib/tabs.js";
import en from "../../patchbay/lib/locales/en.js";
import ru from "../../patchbay/lib/locales/ru.js";

test("absOf and shownPath: tree paths under the root; absolute ones as they are", () => {
  assert.equal(absOf("/r", "src/a.js"), "/r/src/a.js");
  assert.equal(absOf("/r", "/tmp/x.md"), "/tmp/x.md");
  assert.equal(absOf(null, "a"), null);
  assert.equal(shownPath("/r/src/a.js", "/r", "/Users/me"), "src/a.js");
  assert.equal(shownPath("/Users/me/x/y.md", "/r", "/Users/me"), "~/x/y.md");
  assert.equal(shownPath("/tmp/x.md", "/r", "/Users/me"), "/tmp/x.md");
  assert.equal(shownPath("/rr/x.md", "/r", "/Users/me"), "/rr/x.md");
});

test("uiOf: the published look and words over the fallback, which is Patchbay's English files.* words", () => {
  const keys = Object.keys(en).filter((k) => k.startsWith("files."));
  assert.ok(keys.length > 4);
  assert.deepEqual(FALLBACK.text, Object.fromEntries(keys.map((k) => [k.slice(6), en[k]])));
  for (const k of keys) assert.ok(Object.hasOwn(ru, k), `ru lacks ${k}`);
  const dark = tokens(true);
  for (const [k, v] of Object.entries(FALLBACK.color)) assert.equal(dark.color[k], v, k);
  assert.equal(uiOf(null).text.title, "Files");
  const pub = uiOf(tabsUi(tokens(false), false, "ru"));
  assert.equal(pub.text.title, ru["files.title"]);
  assert.equal(pub.color.panel, "#fcfbf7");
  assert.equal(pub.size.head, 36);
});

test("hiddenIn: the panel hidden, or another child of its stack on top; no panel (another layout): shown", () => {
  const body = (active) => ({ id: "panel-body", active, children: [{ id: "files" }, { id: "changes" }] });
  assert.equal(hiddenIn(null, null), false);
  assert.equal(hiddenIn({ id: "panel", hidden: true }, body("files")), true);
  assert.equal(hiddenIn({ id: "panel", hidden: false }, body("files")), false);
  assert.equal(hiddenIn({ id: "panel" }, body("changes")), true);
  assert.equal(hiddenIn({ id: "panel" }, body(undefined)), false, "no active: the first child, files");
  assert.equal(hiddenIn({ id: "panel" }, null), false);
});

test("escRuns: the chat showing gets the keyboard back; else the pane on the left", () => {
  assert.deepEqual(escRuns("chat"), [["layout.hide", { id: "panel" }], ["patchbay-chat.focus"]]);
  assert.deepEqual(escRuns("main"), [["pane.go", { direction: "left" }], ["layout.hide", { id: "panel" }]]);
  assert.deepEqual(escRuns(null), [["pane.go", { direction: "left" }], ["layout.hide", { id: "panel" }]]);
});

test("uiOf: btn comes from the published palette (its acc when it has no btn), never the dark fallback's", () => {
  const light = { dark: false, color: { acc: "#1f5fd6", fg: "#111111" } };
  assert.equal(uiOf(light).color.btn, "#1f5fd6", "a published palette without btn: its own acc");
  assert.equal(uiOf({ dark: false, color: { acc: "#1f5fd6", btn: "#0a4fc4" } }).color.btn, "#0a4fc4");
  assert.equal(uiOf(null).color.btn, FALLBACK.color.btn, "nothing published: the fallback's btn");
  assert.equal(uiOf({}).color.btn, FALLBACK.color.btn);
});

test("layoutNode finds a node by id at any depth, null otherwise", () => {
  const tree = { id: "root", children: [{ id: "a", children: [{ id: "deep" }] }, { id: "b" }] };
  assert.equal(layoutNode(tree, "deep").id, "deep");
  assert.equal(layoutNode(tree, "root"), tree);
  assert.equal(layoutNode(tree, "nope"), null);
  assert.equal(layoutNode(null, "a"), null);
  assert.equal(layoutNode({ id: "x", children: [null, 3, { id: "y" }] }, "y").id, "y");
});

test("workViewActive: the active id, else the first child's, else null", () => {
  assert.equal(workViewActive({ active: "chat", children: [{ id: "x" }] }), "chat");
  assert.equal(workViewActive({ children: [{ id: "x" }] }), "x");
  assert.equal(workViewActive({ active: 3, children: [{ id: "x" }] }), "x");
  assert.equal(workViewActive({ children: [] }), null);
  assert.equal(workViewActive(null), null);
});

test("capEntries: directories first then by name, at most per, at most total over all; limited when it cut", () => {
  const e = [{ name: "b", dir: false }, { name: "a", dir: false }, { name: "z", dir: true }];
  assert.deepEqual(capEntries(e, 0, 500, 5000), { list: [{ name: "z", dir: true }, { name: "a", dir: false }, { name: "b", dir: false }], limited: false });
  const many = Array.from({ length: 6 }, (_, i) => ({ name: `f${i}`, dir: false }));
  const cut = capEntries(many, 0, 4, 100);
  assert.equal(cut.list.length, 4);
  assert.equal(cut.limited, true);
  const shared = capEntries(many, 97, 100, 100);
  assert.equal(shared.list.length, 3, "total minus what other folders hold");
  assert.equal(shared.limited, true);
  assert.deepEqual(capEntries(many, 200, 100, 100).list, [], "no room is never negative");
  assert.equal(capEntries(many, 0, 6, 6).limited, false, "exactly at the caps is not limited");
});

test("markOf: ?? or any A is A, else any U is U, else any D is D, else M", () => {
  for (const [xy, mark] of [["??", "A"], ["A ", "A"], [" A", "A"], ["AM", "A"], ["UU", "U"], ["UD", "U"], ["DU", "U"], [" D", "D"], ["D ", "D"], [" M", "M"], ["M ", "M"], ["MM", "M"], ["R ", "M"]]) {
    assert.equal(markOf(xy), mark, xy);
  }
});

test("marksFrom: <top>/<path> keys with the mark, at most limit entries, empty fields skipped, top trimmed", () => {
  const out = "?? new.txt\0 M a.js\0\0 D gone.js\0";
  assert.deepEqual(marksFrom(out, "/top\n", 10), { "/top/new.txt": "A", "/top/a.js": "M", "/top/gone.js": "D" });
  assert.deepEqual(marksFrom(out, "/top", 2), { "/top/new.txt": "A", "/top/a.js": "M" });
  assert.deepEqual(marksFrom("", "/top", 10), {});
});

test("emptyKey: an error, loading, no root, else no files", () => {
  assert.equal(emptyKey({ error: { message: "" }, loading: true, root: "/r" }), "cannotList");
  assert.equal(emptyKey({ error: null, loading: true, root: "/r" }), "loadingFiles");
  assert.equal(emptyKey({ error: null, loading: false, root: "/r" }), "noFiles");
  assert.equal(emptyKey({ error: null, loading: false, root: undefined }), "noFolder");
  assert.equal(emptyKey({ error: null, loading: true, root: undefined }), "loadingFiles");
});
