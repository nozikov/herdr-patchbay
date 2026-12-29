import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { parseConfig } from "../lib/config.js";
import { fileScope, scopeLabel, gitListArgs, fileRows, MAX_FILES, MAX_FILE_ROWS } from "../lib/find-files.js";

const { listFiles, forgetFileLists, splitUpTo, LIST_TTL_MS, PLAIN_TIMEOUT_MS } = await import("../io/find-files.js");

beforeEach(() => forgetFileLists());

const HOME = "/Users/a";
const CFG = parseConfig(JSON.stringify({ worlds: [{ id: "w", name: "World", hue: 210, projects: [
  { id: "patrons", name: "Patrons", folder: "~/IdeaProjects/patrons-OPC", repos: ["~/IdeaProjects/patrons-SVC"], worktreeRoots: ["~/.herdr/worktrees/patrons-OPC"] },
] }], sidebar: {} }), HOME);
const TREE = `${HOME}/.herdr/worktrees/patrons-OPC/feature/AB-2040`;

test("a session in a worktree gets that worktree plus the repos", () => {
  const scope = fileScope(CFG, { projectId: "patrons", dir: TREE });
  assert.deepEqual(scope.folders, [{ dir: TREE, label: "patrons-OPC (AB-2040)" }, { dir: `${HOME}/IdeaProjects/patrons-SVC`, label: "patrons-SVC" }]);
  assert.equal(scope.hue, 210);
  assert.equal(scopeLabel(scope), "patrons-OPC (AB-2040), patrons-SVC");
});

test("a session in the main checkout gets the project folder", () => {
  const scope = fileScope(CFG, { projectId: "patrons", cwd: `${HOME}/IdeaProjects/patrons-OPC/src` });
  assert.equal(scope.folders[0].dir, `${HOME}/IdeaProjects/patrons-OPC`);
  assert.equal(scope.folders[0].label, "patrons-OPC");
});

test("the project is found by cwd when the session has no project id", () => {
  assert.equal(fileScope(CFG, { cwd: TREE }).projectId, "patrons");
});

test("a project whose repos repeat its folder or each other searches each folder once", () => {
  const cfg = parseConfig(JSON.stringify({ worlds: [{ id: "w", name: "W", hue: 1, projects: [
    { id: "p", name: "P", folder: "~/r", repos: ["~/r", "~/s", "~/s"] }] }], sidebar: {} }), HOME);
  assert.deepEqual(fileScope(cfg, { projectId: "p" }).folders.map((f) => f.dir), [`${HOME}/r`, `${HOME}/s`]);
});

test("a shell with no project has no scope", () => {
  assert.equal(fileScope(CFG, { cwd: "/tmp" }), null);
  assert.equal(fileScope(CFG, { projectId: "none" }), null);
  assert.equal(scopeLabel(null), "");
});

test("git list args add untracked and ignored lists only when wide", () => {
  assert.deepEqual(gitListArgs("/r", false), [["-C", "/r", "ls-files", "-z"]]);
  assert.deepEqual(gitListArgs("/r", true), [["-C", "/r", "ls-files", "-z"], ["-C", "/r", "ls-files", "-z", "--others", "--exclude-standard"],
    ["-C", "/r", "ls-files", "-z", "--others", "--ignored", "--exclude-standard"]]);
});

test("file rows carry name, folder, repo, outside flag and the shortened full path", () => {
  const folder = { dir: `${HOME}/r`, label: "r" };
  const [a, b] = fileRows(folder, ["pom.xml", "src/A.java"], new Set(["pom.xml"]), { hue: 210 }, HOME);
  assert.deepEqual(a, { id: `${HOME}/r/pom.xml`, kind: "files", title: "pom.xml", lower: "pom.xml", dir: "", meta: "r", hue: 210, outside: true, where: "~/r/pom.xml", path: `${HOME}/r/pom.xml` });
  assert.equal(b.title, "A.java");
  assert.equal(b.dir, "src");
  assert.equal(b.outside, false);
});

test("the read is capped", () => {
  const paths = Array.from({ length: MAX_FILES + 5 }, (_, i) => `f${i}`);
  assert.equal(fileRows({ dir: "/r", label: "r" }, paths, new Set(), null).length, MAX_FILES);
  assert.equal(MAX_FILE_ROWS, 200);
});

const stub = (answer) => {
  const calls = [];
  const run = async (cmd, args, opts) => { calls.push({ cmd, args, opts }); return answer(cmd, args); };
  return { run, calls };
};

test("listFiles splits git output on NUL", async () => {
  const { run, calls } = stub(() => ({ code: 0, stdout: "a\0b/c.java\0", stderr: "" }));
  const r = await listFiles({ dir: "/r", label: "r" }, false, { run });
  assert.deepEqual(r.paths, ["a", "b/c.java"]);
  assert.equal(r.outside.size, 0);
  assert.deepEqual(calls.map((c) => c.args), [["-C", "/r", "ls-files", "-z"]]);
});

test("wide adds untracked and ignored paths into outside", async () => {
  const OUT = { "--ignored": "build/x\0", "--others": "new.txt\0" };
  const { run } = stub((_, args) => ({ code: 0, stdout: OUT[["--ignored", "--others"].find((a) => args.includes(a))] ?? "a\0", stderr: "" }));
  const r = await listFiles({ dir: "/r", label: "r" }, true, { run });
  assert.deepEqual(r.paths, ["a", "new.txt", "build/x"]);
  assert.deepEqual([...r.outside], ["new.txt", "build/x"]);
});

test("a folder that is not a git repository falls back to rg", async () => {
  const { run, calls } = stub((cmd) => (cmd === "git" ? { code: 128, stdout: "", stderr: "fatal" } : { code: 0, stdout: "x.md\0d/y.md\0", stderr: "" }));
  const r = await listFiles({ dir: "/plain", label: "plain" }, false, { run });
  assert.deepEqual(r.paths, ["x.md", "d/y.md"]);
  assert.equal(r.outside.size, 0);
  const rg = calls.find((c) => c.cmd === "rg");
  assert.deepEqual(rg.args, ["--files", "--hidden", "--glob", "!.git", "-0"]);
  assert.equal(rg.opts.cwd, "/plain");
});

test("a failing run lists nothing", async () => {
  const run = async () => { throw new Error("no"); };
  assert.deepEqual((await listFiles({ dir: "/r", label: "r" }, true, { run })).paths, []);
});

test("splitUpTo stops at the cap and skips empty pieces", () => {
  assert.deepEqual(splitUpTo("a\0\0b\0c\0", 2), ["a", "b"]);
  assert.deepEqual(splitUpTo("a\0b", 9), ["a", "b"]);
  assert.deepEqual(splitUpTo(null, 9), []);
});

test("a folder's list is kept for a minute per folder and «Вне git» state: the next ask within it runs no git", async () => {
  const { run, calls } = stub(() => ({ code: 0, stdout: "a\0", stderr: "" }));
  let now = 1000;
  const opts = { run, now: () => now };
  const first = await listFiles({ dir: "/r", label: "r" }, false, opts);
  assert.equal(await listFiles({ dir: "/r", label: "r" }, false, opts), first);
  assert.equal(calls.length, 1);
  await listFiles({ dir: "/r", label: "r" }, true, opts);
  await listFiles({ dir: "/s", label: "s" }, false, opts);
  assert.equal(calls.length, 1 + 3 + 1);
  now += LIST_TTL_MS;
  await listFiles({ dir: "/r", label: "r" }, false, opts);
  assert.equal(calls.length, 6);
});

test("a window that closed while git was reading leaves no one waiting, as Herdr never answers a closed view: the next window reads for itself", async () => {
  listFiles({ dir: "/r", label: "r" }, false, { run: () => new Promise(() => {}) });
  const { run, calls } = stub(() => ({ code: 0, stdout: "a\0", stderr: "" }));
  const r = await Promise.race([listFiles({ dir: "/r", label: "r" }, false, { run }), new Promise((resolve) => setTimeout(resolve, 200, null))]);
  assert.deepEqual(r?.paths, ["a"]);
  assert.equal(calls.length, 1);
});

test("a window closed while git answers starts no further read and keeps nothing", async () => {
  let closed = false;
  const { run, calls } = stub(() => { closed = true; return { code: 0, stdout: "a\0", stderr: "" }; });
  const r = await listFiles({ dir: "/r", label: "r" }, true, { run, stale: () => closed });
  assert.deepEqual(r.paths, []);
  assert.equal(calls.length, 1);
  closed = false;
  await listFiles({ dir: "/r", label: "r" }, true, { run, stale: () => false });
  assert.equal(calls.length, 1 + 3, "the stopped read was not kept");
});

test("a closed window starts no plain walk of a non-git folder", async () => {
  const { run, calls } = stub(() => ({ code: 128, stdout: "", stderr: "" }));
  await listFiles({ dir: "/plain", label: "plain" }, false, { run, stale: () => true });
  assert.deepEqual(calls.map((c) => c.cmd), ["git"]);
});

test("the plain walk gives up after a few seconds and its list is capped", async () => {
  const many = Array.from({ length: MAX_FILES + 7 }, (_, i) => `f${i}`).join("\0");
  const { run, calls } = stub((cmd) => (cmd === "git" ? { code: 128, stdout: "" } : { code: 0, stdout: many }));
  const r = await listFiles({ dir: "/plain", label: "plain" }, false, { run });
  assert.equal(r.paths.length, MAX_FILES);
  assert.equal(calls.find((c) => c.cmd === "rg").opts.timeout, PLAIN_TIMEOUT_MS);
  assert.equal(PLAIN_TIMEOUT_MS, 5000);
});

test("files outside git fill only what the cap leaves after the tracked ones", async () => {
  const tracked = Array.from({ length: MAX_FILES - 2 }, (_, i) => `t${i}`).join("\0");
  const { run } = stub((_, args) => ({ code: 0, stdout: args.includes("--others") ? "o1\0o2\0o3\0o4\0" : tracked }));
  const r = await listFiles({ dir: "/r", label: "r" }, true, { run });
  assert.equal(r.paths.length, MAX_FILES);
  assert.equal(r.outside.size, 2);
});

test("a read stopped for a closed window is read again for a window that asks at the same time and is still open", async () => {
  let closed = false;
  const { run, calls } = stub(() => { closed = true; return { code: 0, stdout: "a\0", stderr: "" }; });
  const gone = listFiles({ dir: "/r", label: "r" }, false, { run, stale: () => closed });
  const open = listFiles({ dir: "/r", label: "r" }, false, { run, stale: () => false });
  assert.deepEqual((await gone).paths, []);
  assert.deepEqual((await open).paths, ["a"]);
  assert.equal(calls.length, 2);
});
