import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, reset } from "./stubs/ui.mjs";

const { REGISTRY, findTab, tabArgs, withTab, withoutTab } = await import("../lib/tabs.js");
const { openCode } = await import("../open.js");
const file = { path: "/r/UserService.java", root: "/r", on: null, line: 12, space: "sp1" };
beforeEach(reset);

test("findTab matches space and full path under either a props token or a pane id", () => {
  for (const key of ["123-random", "pane1"]) {
    const registry = { [key]: file };
    assert.equal(findTab(registry, "sp1", file.path), key);
    assert.equal(findTab(registry, "sp2", file.path), null);
    assert.equal(findTab(registry, "sp1", "/other/UserService.java"), null);
  }
  assert.equal(findTab(null, "sp1", file.path), null);
});

test("tabArgs carries the file context and line with a unique props token and the Java display name", () => {
  const args = tabArgs(file), again = tabArgs(file);
  assert.deepEqual(args, { mod: "patchbay-code", props: { path: file.path, root: "/r", on: null, line: 12, token: args.props.token, at: args.props.at }, name: "UserService", space: "sp1", focus: true });
  assert.match(args.props.token, /^\d+-.+$/);
  assert.notEqual(args.props.token, again.props.token);
});

test("withTab and withoutTab update only the requested key without changing the input", () => {
  const initial = { p1: file, p2: { ...file, path: "/r/b.js" } };
  const updated = withTab(initial, "p3", { ...file, path: "/r/c.js" });
  assert.deepEqual(withoutTab(updated, "p1"), { p2: initial.p2, p3: updated.p3 });
  assert.deepEqual(Object.keys(initial), ["p1", "p2"]);
  assert.deepEqual(withoutTab(null, "missing"), {});
});

test("openCode registers before opening so two clicks before first render create one tab", () => {
  openCode(file);
  openCode(file);
  assert.equal(state.runs.length, 1);
  const [command, args] = state.runs[0];
  assert.equal(command, "tab.new");
  const key = args.props.token, entry = state.shared[REGISTRY][key];
  assert.deepEqual(entry, { path: file.path, root: "/r", on: null, space: "sp1", tab: null, name: "UserService", icon: "mods/patchbay-code/icons/kind-class.svg", tone: "unread", at: entry.at });
  assert.equal(state.shared["patchbay.code.goto"].key, key);
  assert.equal(state.shared["patchbay.code.goto"].line, 12);
});

test("openCode selects the registered tab id and posts the requested line to its pane key", () => {
  state.panes = [{ pane: "p1", mod: "patchbay-code" }];
  state.shared[REGISTRY] = { p1: { ...file, tab: "tab1" } };
  openCode(file);
  assert.deepEqual(state.runs, [["tab.select", { id: "tab1" }]]);
  assert.deepEqual(state.shared["patchbay.code.goto"], { key: "p1", line: 12, at: state.shared["patchbay.code.goto"].at });
  assert.equal(typeof state.shared["patchbay.code.goto"].at, "number");
  state.sets = [];
  openCode({ ...file, line: null });
  assert.deepEqual(state.sets, []);
});

test("openCode keeps same-name files and files in different spaces separate", () => {
  openCode(file);
  openCode({ ...file, space: "sp2" });
  openCode({ ...file, path: "/other/UserService.java" });
  assert.equal(state.runs.length, 3);
  assert.equal(Object.keys(state.shared[REGISTRY]).length, 3);
});


test("openCode drops closed panes and pending tokens older than thirty seconds before matching", () => {
  state.panes = [{ pane: "alive", mod: "patchbay-code" }];
  state.shared[REGISTRY] = {
    gone: { ...file, tab: "closed" },
    "1-expired": { ...file, tab: null, at: Date.now() - 30001 },
    alive: { ...file, path: "/r/B.java", tab: "tab2" },
  };
  openCode(file);
  assert.equal(state.runs[0][0], "tab.new");
  const registry = state.shared[REGISTRY];
  assert.equal(registry.gone, undefined);
  assert.equal(registry["1-expired"], undefined);
  assert.equal(registry.alive.tab, "tab2");
  const entry = registry[state.runs[0][1].props.token];
  assert.equal(typeof entry.at, "number");
  assert.equal(entry.at, state.runs[0][1].props.at);
});

test("pruneTabs never drops a tab while the host lists no panes yet, and drops gone panes once it does", async () => {
  const { pruneTabs } = await import("../lib/tabs.js");
  const registry = { p1: { tab: "t1" }, gone: { tab: "t0" } };
  assert.deepEqual(Object.keys(pruneTabs(registry, [])), ["p1", "gone"]);
  assert.deepEqual(Object.keys(pruneTabs(registry, [{ pane: "p1" }])), ["p1"]);
});
