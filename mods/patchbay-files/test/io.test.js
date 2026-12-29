import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, reset, mount, settle, inSpace } from "./helpers.mjs";

beforeEach(reset);

const SH = 'n=0; for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; if [ -d "$p" ]; then kind=d; else kind=f; fi; printf "%s\\0%s\\0" "$kind" "$name"; n=$((n+1)); [ "$n" -gt 500 ] && break; done; test -d "$1"';
const execsOf = (cmd) => state.execs.filter((e) => e[0] === cmd);
const listing = (stdout) => { state.exec = async (cmd) => (cmd === "sh" || cmd === "powershell" ? { code: 0, stdout } : { code: 1 }); };

test("the unix listing is one sh script with the folder as its argument, on the panel's machine", async () => {
  inSpace("/r", { machine: "box" });
  listing("d\0src\0f\0a.txt\0");
  const { f, cx } = mount();
  await settle();
  assert.deepEqual(execsOf("sh")[0], ["sh", ["-c", SH, "files", "/r"], { on: "box" }]);
  assert.deepEqual(f.entries.get(""), [{ name: "src", dir: true }, { name: "a.txt", dir: false }]);
  f.toggle("src/in ner", cx);
  assert.deepEqual(execsOf("sh")[1][1][3], "/r/src/in ner");
});

test("a listing with an odd trailing field or an empty output is read as far as it goes", async () => {
  inSpace("/r");
  listing("f\0a\0d");
  const odd = mount().f;
  await settle();
  assert.deepEqual(odd.entries.get(""), [{ name: "a", dir: false }]);
  listing("");
  const empty = mount().f;
  await settle();
  assert.deepEqual(empty.entries.get(""), []);
});

test("the sh listing ends with test -d, so a missing folder exits non-zero and fails with its stderr", async () => {
  inSpace("/r");
  state.exec = async () => ({ code: 2, stderr: "No such file" });
  const { f } = mount();
  await settle();
  assert.ok(execsOf("sh")[0][1][1].endsWith('; done; test -d "$1"'), "the exit code is whether the folder exists");
  assert.deepEqual(f.error, { message: "No such file" });
  state.exec = async () => ({ code: 2 });
  const quiet = mount().f;
  await settle();
  assert.deepEqual(quiet.error, { message: "" });
});

test("on a Windows host the listing is PowerShell writing UTF-8, which exec decodes, not the console code page; the path is quoted and its curly quotes doubled, as PowerShell reads them as quotes too", async () => {
  state.window = { platform: "windows" };
  state.spaces = [{ active: true, id: "s", folder: "C:\\it's ‘x’" }];
  listing('[{"name":"a","dir":true},{"name":"b","dir":false}]');
  const { f } = mount();
  await settle();
  const [cmd, args, opts] = execsOf("powershell")[0];
  assert.equal(cmd, "powershell");
  assert.deepEqual(opts, { on: null });
  assert.deepEqual(args.slice(0, 2), ["-NoProfile", "-Command"]);
  assert.ok(args[2].startsWith("[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); & { param($p) @(Get-ChildItem -LiteralPath $p -Force -ErrorAction Stop | Where-Object Name -ne '.git' | Select-Object -First 501 | ForEach-Object {"));
  assert.ok(args[2].endsWith("| ConvertTo-Json -Compress } 'C:\\it''s ‘‘x’’'"), "doubled quotes");
  assert.equal(execsOf("sh").length, 0);
  assert.deepEqual(f.entries.get(""), [{ name: "a", dir: true }, { name: "b", dir: false }]);
  listing('{"name":"only","dir":false}');
  const one = mount().f;
  await settle();
  assert.deepEqual(one.entries.get(""), [{ name: "only", dir: false }], "one item is not an array in ConvertTo-Json");
  listing("");
  const none = mount().f;
  await settle();
  assert.deepEqual(none.entries.get(""), []);
});

test("a remote folder is listed with sh even on a Windows host, and PowerShell only when its sh is missing", async () => {
  state.window = { platform: "windows" };
  inSpace("/r", { machine: "box" });
  listing("f\0a\0");
  await settle();
  const first = mount().f;
  await settle();
  assert.equal(execsOf("powershell").length, 0);
  assert.deepEqual(first.entries.get(""), [{ name: "a", dir: false }]);
  state.execs = [];
  state.exec = async (cmd) => {
    if (cmd === "sh") throw new Error("cannot start sh: program not found");
    return { code: 0, stdout: '[{"name":"w","dir":true}]' };
  };
  const win = mount().f;
  await settle();
  assert.equal(execsOf("powershell")[0][2].on, "box");
  assert.deepEqual(win.entries.get(""), [{ name: "w", dir: true }]);
  state.exec = async () => { throw new Error("spawn failed"); };
  const other = mount().f;
  await settle();
  assert.deepEqual(other.error, { message: "spawn failed" }, "any other failure is shown");
});

test("the PowerShell listing's folder test: a container that is no reparse point, a reparse point with no LinkType, or a link whose target folder exists", async () => {
  state.window = { platform: "windows" };
  inSpace("C:\\r");
  listing("[]");
  mount();
  await settle();
  const script = execsOf("powershell")[0][1][2];
  const dir = "dir=($_.PSIsContainer -and (-not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -or -not $_.LinkType -or ($_.Target -and [IO.Directory]::Exists(([IO.Path]::Combine([IO.Path]::GetDirectoryName($_.FullName), $_.Target[0]))))))";
  assert.ok(script.includes(dir), script);
});

const contextOf = (over) => { Object.assign(state, over); const { f } = mount(); return { cwd: f.context.cwd, on: f.context.on, key: f.context.key }; };

test("location: the focused pane's cwd, else the focus's, else the space's folder", () => {
  const space = [{ active: true, id: "s", folder: "/sp", machine: "m" }, { active: false, id: "x", folder: "/other" }];
  assert.deepEqual(contextOf({ spaces: space }), { cwd: "/sp", on: "m", key: '{"cwd":"/sp","on":"m","space":"s"}' });
  reset();
  assert.equal(contextOf({ spaces: space, focused: { pane: "p1" }, panes: [{ pane: "p1", cwd: "/pc" }] }).cwd, "/pc");
  reset();
  assert.equal(contextOf({ spaces: space, focused: { pane: "p1", cwd: "/fc" }, panes: [{ pane: "p2", cwd: "/pc" }] }).cwd, "/fc");
  reset();
  assert.equal(contextOf({ spaces: space, focused: { pane: "p1" }, panes: [{ pane: "p1", cwd: "" }] }).cwd, "/sp", "an empty cwd falls through");
});

test("location: a focused terminal with no pane takes its machine from the terminal id; no space gives a bare key", () => {
  const space = [{ active: true, id: "s", folder: "/sp", machine: "m" }];
  const term = (terminal) => contextOf({ spaces: space, focused: { pane: null, terminal, cwd: "/tc" } });
  reset();
  assert.deepEqual(term("box/t1"), { cwd: "/tc", on: "box", key: '{"cwd":"/tc","on":"box","space":"s"}' });
  reset();
  assert.equal(term("t1").on, null, "not the space's machine");
  reset();
  assert.equal(contextOf({ spaces: space, focused: { pane: undefined, cwd: "/fc" } }).on, "m", "only an explicit null pane means a terminal");
  reset();
  assert.deepEqual(contextOf({ spaces: [{ active: false, id: "x" }] }), { cwd: undefined, on: null, key: '{"on":null}' });
});

test("a listing cut short drops entries with an empty name", async () => {
  inSpace("/r");
  listing("f\0\0d\0\0f\0b\0");
  const f = mount().f;
  await settle();
  assert.deepEqual(f.entries.get(""), [{ name: "b", dir: false }]);
});
