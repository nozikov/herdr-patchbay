import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, reset, fakeCx, settle } from "./stubs/ui.mjs";

const { default: Code } = await import("../main.js");
const KEY = "patchbay.code.tabs", GOTO = "patchbay.code.goto";
const PATH = "/r/src/A.java";
const lines = Array.from({ length: 100 }, (_, i) => `line ${i + 1}`).join("\n");
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
let watches;
beforeEach(() => {
  reset(); watches = [];
  state.spaces = [{ id: "sp1", active: true }];
  state.props = { path: PATH, root: "/r", on: null, line: 3, token: "1-new", at: Date.now() };
  state.files[PATH] = lines;
  state.exec = async () => ({ code: 0, stdout: " M src/A.java\0" });
  state.watchFolder = path => {
    const d = deferred(); d.path = path; d.cancelled = false;
    d.promise.cancel = () => { d.cancelled = true; d.resolve([]); };
    watches.push(d); return d.promise;
  };
});
function mount() {
  const tab = Object.create(Code.prototype), cx = fakeCx();
  tab.init({}, cx);
  return { tab, cx };
}
function focus(tab, cx) {
  state.panes = [{ pane: "p1", tab: "t1", mod: "patchbay-code" }];
  state.focused = { pane: "p1", tab: "t1" };
  tab.render(cx);
}
function tick(cx) { cx.timerFns.forEach(fn => fn(cx)); }
const currentLine = tab => tab.code.value().slice(0, tab.code.selected_range().start).split("\n").length;

test("init registers the token, reads Java readonly at line three, and first render binds its pane and tab", async () => {
  const { tab, cx } = mount();
  assert.equal(state.shared[KEY]["1-new"].name, "A");
  await settle();
  focus(tab, cx);
  assert.equal(state.shared[KEY]["1-new"], undefined);
  assert.deepEqual(state.shared[KEY].p1, { path: PATH, root: "/r", on: null, space: "sp1", tab: "t1", name: "A", icon: "mods/patchbay-code/icons/kind-class.svg", tone: "unread", at: state.shared[KEY].p1.at });
  assert.ok(Number.isFinite(state.shared[KEY].p1.at));
  assert.equal(tab.code.options.language, "java");
  assert.equal(tab.code.options.readonly, true);
  assert.equal(currentLine(tab), 3);
  assert.ok(tab.code.selections[0].start > tab.code.selected.start, "scroll past the target before selecting it to centre the line");
  assert.equal(tab.rel, "src/A.java");
  assert.equal(tab.project, "r");
  tab.close();
  assert.deepEqual(state.shared[KEY], {});
  assert.equal(state.editors[0].released, 1);
  assert.equal(watches[0].cancelled, true);
});

test("first render never takes another live entry's pane or a pane of another mod", async () => {
  const { tab, cx } = mount(); await settle();
  state.panes = [{ pane: "other", mod: "patchbay-code" }];
  state.shared[KEY].other = { path: "/r/B.java", tab: "other-tab" };
  state.focused = { pane: "other", tab: "other-tab" };
  tab.render(cx);
  assert.equal(tab.key, "1-new");
  state.panes = [{ pane: "terminal", mod: "patchbay-chat" }];
  state.focused = { pane: "terminal", tab: "terminal-tab" };
  tab.render(cx);
  assert.equal(tab.key, "1-new");
  tab.close();
});

test("a new code tab's init keeps every other tab's entry, since panes() is still empty there", () => {
  const at = Date.now();
  state.panes = [];
  state.shared[KEY] = { p0: { path: "/r/B.java", space: "sp1", tab: "t0" }, "2-fresh": { tab: null, at } };
  const { tab } = mount();
  assert.deepEqual(Object.keys(state.shared[KEY]).sort(), ["1-new", "2-fresh", "p0"]);
  tab.close();
});

test("a code tab that never gets focus still finds its pane by its tab's name in its space", async () => {
  const { tab, cx } = mount(); await settle();
  state.panes = [{ pane: "p1", tab: "t1", mod: "patchbay-code" }, { pane: "p2", tab: "t2", mod: "patchbay-code" }];
  state.spaces = [{ id: "sp1", active: true, tabs: [{ id: "t1", name: "A" }, { id: "t2", name: "B" }] }];
  state.focused = { pane: "term", tab: "t9" };
  tick(cx);
  assert.equal(tab.key, "p1");
  assert.equal(state.shared[KEY].p1.tab, "t1");
  assert.equal(state.shared[KEY]["1-new"], undefined);
  tab.close();
});

test("two unfocused tabs with the same name wait for focus instead of guessing", async () => {
  const { tab, cx } = mount(); await settle();
  state.panes = [{ pane: "p1", tab: "t1", mod: "patchbay-code" }, { pane: "p2", tab: "t2", mod: "patchbay-code" }];
  state.spaces = [{ id: "sp1", active: true, tabs: [{ id: "t1", name: "A" }, { id: "t2", name: "A" }] }];
  state.focused = { pane: "term", tab: "t9" };
  tick(cx);
  assert.equal(tab.key, "1-new");
  state.focused = { pane: "p2", tab: "t2" };
  tick(cx);
  assert.equal(tab.key, "p2");
  tab.close();
});

test("after a reload a tab takes back its own bound entry, so its icon and worktree place never drop", async () => {
  const old = Date.now() - 600000;
  state.props = { ...state.props, at: old };
  state.panes = [];
  state.shared[KEY] = { p1: { path: PATH, root: "/r", on: null, space: "sp1", tab: "t1", name: "A", at: old } };
  const { tab, cx } = mount(); await settle();
  assert.equal(tab.key, "p1");
  assert.deepEqual(Object.keys(state.shared[KEY]), ["p1"]);
  assert.equal(state.shared[KEY].p1.tab, "t1");
  tick(cx);
  assert.deepEqual(Object.keys(state.shared[KEY]), ["p1"]);
  tab.close();
});

test("after a restart that lost the registry, a tab registers afresh and binds by name, whatever its old props time", async () => {
  state.props = { ...state.props, at: Date.now() - 600000 };
  state.shared[KEY] = {};
  const { tab, cx } = mount(); await settle();
  assert.ok(Date.now() - state.shared[KEY]["1-new"].at < 5000);
  state.panes = [{ pane: "p1", tab: "t1", mod: "patchbay-code" }];
  state.spaces = [{ id: "sp1", active: true, tabs: [{ id: "t1", name: "A" }] }];
  tick(cx);
  assert.equal(tab.key, "p1");
  tab.close();
});

test("binary, missing and unreadable files show safe states and a reappearing file recovers", async () => {
  for (const [value, error] of [["a\0b", "binary"], [null, "gone"], [new Error("denied"), "unreadable"]]) {
    state.files[PATH] = value;
    const { tab, cx } = mount(); await settle();
    assert.equal(tab.fileError, error);
    assert.equal(tab.code, null);
    state.files[PATH] = "restored";
    watches.at(-1).resolve([PATH]); await settle();
    assert.equal(tab.fileError, null);
    assert.equal(tab.code.options.value, "restored");
    assert.doesNotThrow(() => tab.render(cx));
    tab.close();
  }
});

test("huge and minified files are capped with the translated truncated message", async () => {
  state.files[PATH] = "x".repeat(500000);
  state.shared["patchbay.ui"] = { lang: "ru" };
  const { tab } = mount(); await settle();
  assert.equal(tab.code.options.value, `${"x".repeat(400000)}\n… (файл обрезан)`);
  tab.close();
});

test("markdown starts in preview, renders fences, saves source preference and opens relative links as tabs", async () => {
  const storage = new Map();
  globalThis.localStorage = { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v) };
  state.props.path = "/r/readme.md"; state.props.line = null;
  state.files[state.props.path] = "# Title\n\n```js\nconst a = 1;\n```";
  const { tab, cx } = mount(); await settle();
  assert.equal(tab.view, "preview");
  tab.render(cx);
  assert.ok(state.markdown.includes("# Title"));
  tab.setView("source", cx);
  assert.equal(storage.get("mdview:/r/readme.md"), "source");
  tab.link("guide.md", cx);
  assert.equal(state.runs.at(-1)[1].props.path, "/r/guide.md");
  tab.link("https://example.com", cx);
  assert.deepEqual(cx.opened, ["https://example.com"]);
  tab.copy("const a = 1;", "copy1", cx);
  assert.deepEqual(cx.clipboard, ["const a = 1;"]);
  tab.close();
  delete globalThis.localStorage;
});

test("a goto for the original token survives pane binding and loading, then pane gotos select the requested line", async () => {
  const { tab, cx } = mount();
  state.shared[GOTO] = { key: "1-new", line: 9, at: 1 };
  focus(tab, cx); tick(cx); await settle(); tick(cx);
  assert.equal(currentLine(tab), 9);
  state.shared[GOTO] = { key: "p1", line: 12, at: 2 }; tick(cx);
  assert.equal(currentLine(tab), 12);
  state.shared[GOTO] = { key: "another", line: 2, at: 3 }; tick(cx);
  assert.equal(currentLine(tab), 12);
  tab.close();
});

test("folder watching ignores unrelated files, reloads matching batches, preserves the cursor line, and cancels on close", async () => {
  const { tab } = mount(); await settle();
  tab.code.set_selected_range({ start: 49, end: 49 });
  assert.equal(currentLine(tab), 8);
  assert.equal(watches[0].path, "/r/src");
  const reads = state.reads.length;
  watches[0].resolve(["/r/src/Other.java"]); await settle();
  assert.equal(state.reads.length, reads);
  const old = tab.code;
  state.files[PATH] = lines.replaceAll("line ", "changed line ");
  watches[1].resolve(["/r/src"]); await settle();
  assert.equal(currentLine(tab), 8);
  assert.equal(old.released, 1);
  assert.ok(tab.code.value().startsWith("changed line"));
  tab.close(); await settle();
  assert.equal(watches.at(-1).cancelled, true);
});

test("a read completing after close cannot create an editor or restore its registry entry", async () => {
  const d = deferred(); state.exec = () => d.promise;
  const { tab } = mount(); tab.close();
  d.resolve({ code: 0, stdout: "" }); await settle();
  assert.equal(state.editors.length, 0);
  assert.deepEqual(state.shared[KEY], {});
});

test("language fallbacks use the spike mappings and unverified Gradle and properties stay plain", async () => {
  for (const [name, language] of [["A.kt", "java"], ["a.kts", "java"], ["a.tsx", "js"], ["a.cts", "js"], ["Dockerfile", "bash"], ["a.toml", "yaml"], ["a.gradle", "txt"], ["a.properties", "txt"]]) {
    state.props.path = `/r/${name}`; state.files[state.props.path] = "text";
    const { tab } = mount(); await settle();
    assert.equal(tab.code.options.language, language, name); tab.close();
  }
});


test("git status on reload cannot write the index or trigger a filesystem monitor", async () => {
  const { tab } = mount(); await settle();
  const [command, args, options] = state.execs[0];
  assert.equal(command, "git");
  assert.deepEqual(args, ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain", "-z", "--", PATH]);
  assert.deepEqual(options, { cwd: "/r", on: null, timeout: 3000 });
  tab.close();
});

test("a Markdown file opened with an explicit line shows the source at that line", async () => {
  state.props.path = "/r/readme.md"; state.props.line = 9;
  state.files[state.props.path] = lines;
  const { tab } = mount(); await settle();
  assert.equal(tab.view, "source");
  assert.equal(currentLine(tab), 9);
  tab.close();
});

test("returning focus rereads the file even when folder watching is unavailable", async () => {
  state.watchFolder = () => { throw new Error("watch unavailable"); };
  const { tab, cx } = mount(); await settle(); focus(tab, cx);
  state.focused = { pane: "elsewhere", tab: "other" }; tab.render(cx);
  state.files[PATH] = "updated"; focus(tab, cx); await settle();
  assert.equal(tab.code.value(), "updated");
  tab.close();
});

test("coming back to an unchanged file keeps its editor, so the reader's scroll is not reset to the cursor", async () => {
  const { tab, cx } = mount();
  await settle();
  const first = tab.code;
  focus(tab, cx);
  state.focused = { pane: "other", tab: "t2" }; tab.render(cx);
  state.focused = { pane: "p1", tab: "t1" }; tab.render(cx);
  await settle();
  assert.equal(tab.code, first);
  state.files[PATH] = `${lines}\nline 101`;
  state.focused = { pane: "other", tab: "t2" }; tab.render(cx);
  state.focused = { pane: "p1", tab: "t1" }; tab.render(cx);
  await settle();
  assert.notEqual(tab.code, first);
});

test("opened with no file at all (the install check, a bare mod.open) the tab draws the gone state and touches no registry", () => {
  state.props = {};
  state.shared[KEY] = { p0: { path: "/r/B.java", tab: "t0" } };
  const tab = Object.create(Code.prototype), cx = fakeCx();
  tab.init({}, cx);
  tab.render(cx);
  assert.equal(tab.fileError, "gone");
  assert.deepEqual(Object.keys(state.shared[KEY]), ["p0"]);
  tab.close();
  assert.deepEqual(Object.keys(state.shared[KEY]), ["p0"]);
});
