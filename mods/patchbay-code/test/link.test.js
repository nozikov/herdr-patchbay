import "./stubs/hooks.mjs";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { state, reset } from "./stubs/ui.mjs";

const { handleLink } = await import("../link.js");
const dir = mkdtempSync(join(tmpdir(), "pb-code-link-"));
mkdirSync(join(dir, "src"));
after(() => rmSync(dir, { recursive: true }));
beforeEach(reset);
const click = (path = "/r/a.java", source = {}, line = 12) => ({ link: { kind: "file", path, line }, source: { cwd: dir, space: "sp1", machine: null, ...source } });

test("a terminal file:line opens a code tab in the source space using its git root", async () => {
  state.exec = async () => ({ code: 0, stdout: "/worktree\n" });
  assert.equal(await handleLink(click()), "handled");
  const [command, args] = state.runs[0];
  assert.equal(command, "tab.new");
  assert.equal(args.props.path, "/r/a.java");
  assert.equal(args.props.line, 12);
  assert.equal(args.props.root, "/worktree");
  assert.equal(args.space, "sp1");
  assert.deepEqual(state.execs, [["git", ["rev-parse", "--show-toplevel"], { cwd: dir }]]);
});

test("a folder passes to the system without opening a tab or running git", async () => {
  assert.equal(await handleLink(click(join(dir, "src"))), "pass");
  assert.deepEqual(state.runs, []);
  assert.deepEqual(state.execs, []);
});

test("a registered file selects the existing tab in the terminal's space", async () => {
  state.panes = [{ pane: "p1", mod: "patchbay-code" }];
  state.shared["patchbay.code.tabs"] = { p1: { path: "/r/a.java", space: "sp1", tab: "tab1" } };
  assert.equal(await handleLink(click()), "handled");
  assert.deepEqual(state.runs, [["tab.select", { id: "tab1" }]]);
  assert.equal(state.shared["patchbay.code.goto"].line, 12);
});

test("a failed git lookup falls back to the file folder and invalid lines become null", async () => {
  state.exec = async () => { throw new Error("git missing"); };
  assert.equal(await handleLink(click("/r/a.java", {}, -1)), "handled");
  assert.equal(state.runs[0][1].props.root, "/r");
  assert.equal(state.runs[0][1].props.line, null);
  reset();
  await handleLink(click("/a.java", { cwd: null }));
  assert.equal(state.runs[0][1].props.root, "/");
  assert.deepEqual(state.execs, []);
});

test("URLs, remote files, relative paths, missing paths and system-opened binary formats pass", async () => {
  const clicks = [{ link: { kind: "url", url: "https://x.test" } }, click("/r/a.java", { machine: "box" }), click("relative.java"), click(null), ...["PNG", "pdf", "zip", "mp3"].map(ext => click(`/r/a.${ext}`))];
  for (const c of clicks) assert.equal(await handleLink(c), "pass");
  assert.deepEqual(state.runs, []);
  assert.deepEqual(state.execs, []);
});
