import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkCopy, removeArgs } from "../io/check.js";
import { placesOf } from "../lib/places.js";

let root, copies, repo;
const ENV = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", GIT_AUTHOR_NAME: "a", GIT_AUTHOR_EMAIL: "a@x", GIT_COMMITTER_NAME: "a", GIT_COMMITTER_EMAIL: "a@x" };
const git = (dir, ...args) => execFileSync("git", ["-C", dir, ...args], { env: ENV, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const exec = async (command, args) => {
  const r = spawnSync(command, args, { env: ENV, encoding: "utf8" });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
};
const NOBODY = { known: true, sessions: [], processes: [] };
const check = (path, places = NOBODY, run = exec) => checkCopy(path, { exec: run, root: copies, places });

function commit(dir, file, text = file) {
  writeFileSync(join(dir, file), text);
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", `add ${file}`);
}

function newRepo(name, branch) {
  const dir = join(root, name);
  mkdirSync(dir);
  git(dir, "init", "-q", "-b", branch);
  writeFileSync(join(dir, ".gitignore"), "node_modules/\n.env\n*.db\nlocal/\n");
  commit(dir, "first");
  return dir;
}

function copyOf(name, { of = repo, from = [] } = {}) {
  const dir = join(copies, "app", name);
  git(of, "worktree", "add", "-q", ...(from.length ? from : ["-b", name]), dir);
  return dir;
}

before(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "pb-disk-")));
  copies = join(root, "copies");
  mkdirSync(join(copies, "app"), { recursive: true });
  repo = newRepo("app", "main");
});
after(() => rmSync(root, { recursive: true, force: true }));

test("a clean copy whose branch is in main is ready, and git removes it without force and keeps the branch", async () => {
  const dir = copyOf("ready");
  const found = await check(dir);
  assert.deepEqual({ why: found.why, base: found.base, repo: found.repo }, { why: "ready", base: "main", repo });
  assert.equal(removeArgs(found, dir).includes("--force"), false);
  assert.equal((await exec("git", removeArgs(found, dir))).code, 0);
  assert.equal(existsSync(dir), false);
  assert.match(git(repo, "branch", "--list", "ready"), /ready/);
});

test("changed and untracked files are unsaved work, each file of a new folder counted, whatever git's own settings hide", async () => {
  const dir = copyOf("unsaved");
  git(repo, "config", "status.showUntrackedFiles", "no");
  mkdirSync(join(dir, "new"));
  writeFileSync(join(dir, "new", "a"), "a");
  writeFileSync(join(dir, "new", "b"), "b");
  writeFileSync(join(dir, "first"), "changed");
  const found = await check(dir);
  git(repo, "config", "--unset", "status.showUntrackedFiles");
  assert.deepEqual(found, { why: "unsaved", n: 3 });
});

test("a change git was told not to look at is not taken for a clean copy", async () => {
  const dir = copyOf("hidden");
  git(dir, "update-index", "--assume-unchanged", "first");
  writeFileSync(join(dir, "first"), "changed in secret");
  assert.equal((await check(dir)).why, "unknown");
});

test("commits that main does not have are named by their number", async () => {
  const dir = copyOf("ahead");
  commit(dir, "one");
  commit(dir, "two");
  assert.deepEqual(await check(dir), { why: "commits", n: 2, base: "main" });
});

test("a branch squashed into main is in main though its commits are not", async () => {
  const dir = copyOf("squashed");
  commit(dir, "sq1");
  commit(dir, "sq2");
  git(repo, "merge", "-q", "--squash", "squashed");
  git(repo, "commit", "-qm", "squashed work");
  commit(repo, "later");
  assert.equal((await check(dir)).why, "ready");
});

test("a pull request that got another commit on the server and was squashed holds the copy's work, as Delete in the session's menu judges; before the squash it does not", async () => {
  const hub = newRepo("hub", "main");
  const clone = join(root, "hub-clone");
  execFileSync("git", ["clone", "-q", hub, clone], { env: ENV });
  const dir = copyOf("grown", { of: clone });
  commit(dir, "first", "two");
  git(dir, "push", "-q", "origin", "grown");
  git(hub, "checkout", "-q", "grown");
  commit(hub, "first", "three");
  git(clone, "fetch", "-q");
  assert.deepEqual(await check(dir), { why: "commits", n: 1, base: "main" });
  git(hub, "checkout", "-q", "main");
  git(hub, "merge", "-q", "--squash", "grown");
  git(hub, "commit", "-qm", "grown (#1)");
  git(clone, "fetch", "-q");
  assert.equal((await check(dir)).why, "ready");
});

test("a project whose main branch is master, known from its remote, is compared with master", async () => {
  const upstream = newRepo("upstream", "master");
  const clone = join(root, "clone");
  execFileSync("git", ["clone", "-q", upstream, clone], { env: ENV });
  git(clone, "checkout", "-q", "-b", "somewhere-else");
  const dir = copyOf("on-master", { of: clone });
  assert.deepEqual([(await check(dir)).why, (await check(dir)).base], ["ready", "master"]);
  commit(dir, "extra");
  assert.deepEqual(await check(dir), { why: "commits", n: 1, base: "master" });
});

test("the branch checked out in the project's folder is not taken for the main one", async () => {
  const odd = newRepo("odd", "trunk");
  const dir = copyOf("of-odd", { of: odd });
  assert.equal((await check(dir)).why, "unknown");
});

test("a commit without a branch must itself be in main: the same work there under another commit is not enough", async () => {
  const dir = copyOf("loose", { from: ["--detach"] });
  assert.equal((await check(dir)).why, "ready");
  commit(dir, "loose-work");
  assert.equal((await check(dir)).why, "commits");
  git(repo, "cherry-pick", git(dir, "rev-parse", "HEAD").trim());
  git(repo, "commit", "-q", "--amend", "-m", "reworded");
  assert.equal((await check(dir)).why, "commits");
});

test("ignored files go with the copy, but a key, an .env or a database among them stops it, except in what a build makes again", async () => {
  const dir = copyOf("ignored");
  mkdirSync(join(dir, "node_modules", "x"), { recursive: true });
  writeFileSync(join(dir, "node_modules", "x", "examples.db"), "");
  assert.equal((await check(dir)).why, "ready");
  writeFileSync(join(dir, ".env"), "TOKEN=1");
  assert.deepEqual(await check(dir), { why: "valuable", name: ".env" });
  rmSync(join(dir, ".env"));
  mkdirSync(join(dir, "local"));
  writeFileSync(join(dir, "local", "Loans.DB"), "");
  assert.deepEqual(await check(dir), { why: "valuable", name: "local/Loans.DB" });
});

test("another repository inside an ignored folder stops it", async () => {
  const dir = copyOf("nesting");
  mkdirSync(join(dir, "local", "inner"), { recursive: true });
  git(join(dir, "local", "inner"), "init", "-q");
  assert.deepEqual(await check(dir), { why: "valuable", name: "local/inner" });
});

test("a copy git has locked is not ready", async () => {
  const dir = copyOf("locked");
  git(repo, "worktree", "lock", dir);
  assert.equal((await check(dir)).why, "locked");
});

test("the project's own folder, a folder outside the copies and a plain folder are never offered", async () => {
  assert.equal((await check(repo)).why, "unknown");
  const own = join(copies, "app", "own");
  mkdirSync(own);
  git(own, "init", "-q", "-b", "main");
  commit(own, "x");
  assert.equal((await check(own)).why, "unknown");
  const plain = join(copies, "app", "plain");
  mkdirSync(plain);
  assert.equal((await check(plain)).why, "unknown");
  assert.equal((await check(`${copies}/app/../../app`)).why, "unknown");
});

test("a session in the folder or under it, awake or asleep, and any program working there stop it", async () => {
  const dir = copyOf("taken");
  const at = (over) => check(dir, { ...NOBODY, ...over });
  assert.deepEqual(await at({ sessions: [{ dir: `${dir}/sub`, asleep: false }] }), { why: "open" });
  assert.deepEqual(await at({ sessions: [{ dir, asleep: true }] }), { why: "asleep" });
  assert.deepEqual(await at({ processes: [{ dir: dir.toUpperCase(), name: "node" }] }), { why: "process", name: "node" });
  assert.equal((await at({ sessions: [{ dir: `${dir}-2`, asleep: false }] })).why, "ready");
});

test("what could not be asked is not ready: who works where, or any single git answer", async () => {
  const dir = copyOf("mute");
  assert.equal((await check(dir, { ...NOBODY, known: false })).why, "unknown");
  const asked = [];
  await check(dir, NOBODY, async (command, args) => { asked.push(args); return exec(command, args); });
  assert.ok(asked.length > 6);
  for (let silent = 0; silent < asked.length; silent++) {
    let at = 0;
    const found = await check(dir, NOBODY, async (command, args) => {
      if (at++ === silent) throw new Error("timed out");
      return exec(command, args);
    });
    const other = asked[silent].includes("symbolic-ref") ? "ready" : "unknown";
    assert.equal(found.why, other, asked[silent].join(" "));
  }
});

test("who works where: open and sleeping sessions of the board, blocked ones of the store, terminals and programs", () => {
  const board = { cards: [{ closed: false, dir: "/w/a" }, { closed: true, slept: true, dir: "/w/b" }, { closed: true, dir: "/w/gone" }] };
  const store = JSON.stringify({ records: { x: { parkedAt: 1, parkedSnap: { cwd: "/w/c" } }, y: { asleepAt: 1, asleepSnap: { cwd: "/w/d" } },
    z: { archived: true, parkedAt: 1, parkedSnap: { cwd: "/w/old" } } } });
  const terminals = [{ address: "t", cwd: "/w/e", foreground: { cwd: "/w/f" } }, { state: "ended", cwd: "/w/old" }];
  const lsof = { code: 0, stdout: "p1\nczsh\nfcwd\nn/w/g\np2\ncjava\nfcwd\nn/w/\\xd1\\x82\n" };
  const places = placesOf({ board, store, terminals, lsof });
  assert.equal(places.known, true);
  assert.deepEqual(places.sessions.map((s) => [s.dir, s.asleep]), [["/w/a", false], ["/w/b", true], ["/w/c", true], ["/w/d", true], ["/w/e", false], ["/w/f", false]]);
  assert.deepEqual(places.processes, [{ dir: "/w/g", name: "zsh" }, { dir: "/w/\u0442", name: "java" }]);
});

test("a source that did not answer leaves who works where unknown", () => {
  const full = { board: { cards: [] }, store: "{\"records\":{}}", terminals: [], lsof: { code: 0, stdout: "p1\ncx\nn/\n" } };
  assert.equal(placesOf(full).known, true);
  for (const lost of [{ board: null }, { store: null }, { store: "{" }, { terminals: null }, { lsof: null }, { lsof: { code: 1, stdout: "p1\ncx\nn/\n" } }, { lsof: { code: 0, stdout: "" } }]) {
    assert.equal(placesOf({ ...full, ...lost }).known, false, JSON.stringify(lost));
  }
});
