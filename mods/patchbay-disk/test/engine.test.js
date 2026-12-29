import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, execFile, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Disk } from "../io/engine.js";
import { measureArgs, stopArgs } from "../io/measure.js";

const ENV = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null", GIT_AUTHOR_NAME: "a", GIT_AUTHOR_EMAIL: "a@x", GIT_COMMITTER_NAME: "a", GIT_COMMITTER_EMAIL: "a@x" };
const git = (dir, ...args) => execFileSync("git", ["-C", dir, ...args], { env: ENV, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const really = (command, args) => new Promise((resolve) => {
  execFile(command, args, { env: ENV, encoding: "utf8" }, (error, stdout, stderr) => resolve({ code: error ? error.code ?? 1 : 0, stdout, stderr }));
});
const NO_PROGRAMS = { code: 0, stdout: "p1\ncx\nfcwd\nn/\n", stderr: "" };

function home(copies) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "pb-engine-")));
  const repo = join(root, "app"), herdr = join(root, ".herdr");
  mkdirSync(repo);
  git(repo, "init", "-q", "-b", "main");
  writeFileSync(join(repo, "f"), "f");
  git(repo, "add", "-A");
  git(repo, "commit", "-qm", "f");
  mkdirSync(join(herdr, "coordinators", "fw", "notes", "video"), { recursive: true });
  writeFileSync(join(herdr, "coordinators", "fw", "notes", "video", "a.mp4"), "x".repeat(9000));
  mkdirSync(join(herdr, "worktrees", "app"), { recursive: true });
  const dirs = copies.map((name) => { const dir = join(herdr, "worktrees", "app", name); git(repo, "worktree", "add", "-q", "-b", name, dir); return dir; });
  return { root, herdr, repo, dirs };
}

function hostOf({ herdr, root }, over = {}) {
  const asked = [];
  return {
    asked, root: herdr, tmp: root,
    exec: async (command, args, options) => {
      asked.push([command, ...args]);
      const said = await over.exec?.(command, args, options);
      return said ?? (command === "lsof" ? NO_PROGRAMS : really(command, args));
    },
    sources: async () => over.sources?.() ?? { board: { cards: [] }, store: "{\"records\":{}}", terminals: [] },
    names: async () => ({ worlds: [], worldNames: { fw: "Eastley" } }),
    sleep: (ms) => new Promise((done) => setTimeout(done, Math.min(ms, 5))),
  };
}

async function until(what) {
  const giveUpAt = Date.now() + 60000;
  while (!what() && Date.now() < giveUpAt) await new Promise((done) => setTimeout(done, 5));
  assert.ok(what(), String(what));
}

async function opened(host) {
  const disk = new Disk();
  disk.open();
  const beat = setInterval(() => disk.seen(), 50).unref();
  const work = disk.work(host);
  await until(() => disk.listedFor === disk.openings && disk.items.every((item) => item.kb != null && (item.kind !== "copy" || item.verdict)));
  return { disk, close: async () => { clearInterval(beat); disk.closed(); await work; }, work };
}
const item = (disk, name) => disk.items.find((one) => one.name === name);

test("opening finds, checks and measures everything one after another, and the ready copy goes by git alone after two answers", async () => {
  const at = home(["one", "two"]);
  try {
    writeFileSync(join(at.dirs[1], "new"), "unsaved");
    const host = hostOf(at);
    const { disk, close } = await opened(host);
    assert.deepEqual([item(disk, "one").verdict.why, item(disk, "two").verdict.why], ["ready", "unsaved"]);
    assert.ok(item(disk, "video").kb > 0 && item(disk, "video").at > 0);
    assert.ok(disk.space.freeKb > 0);
    disk.remove([at.dirs[0], at.dirs[1]]);
    await until(() => !item(disk, "one"));
    assert.equal(existsSync(at.dirs[0]), false);
    assert.equal(existsSync(at.dirs[1]), true);
    const removals = host.asked.filter((c) => c.includes("remove"));
    assert.deepEqual(removals, [["git", "-C", at.repo, "worktree", "remove", at.dirs[0]]]);
    assert.equal(host.asked.some(([command]) => command === "rm"), false);
    await close();
  } finally { rmSync(at.root, { recursive: true, force: true }); }
});

test("everything is checked again right before the removal: work written, or a session opened, since the check keeps the copy and says why", async () => {
  const at = home(["edited", "taken"]);
  try {
    let cards = [];
    const { disk, close } = await opened(hostOf(at, { sources: () => ({ board: { cards }, store: "{\"records\":{}}", terminals: [] }) }));
    assert.equal(item(disk, "edited").verdict.why, "ready");
    writeFileSync(join(at.dirs[0], "late"), "work");
    cards = [{ closed: false, dir: at.dirs[1] }];
    disk.remove(at.dirs);
    await until(() => disk.items.filter((one) => one.error).length === 2);
    assert.deepEqual([item(disk, "edited").verdict, item(disk, "taken").verdict], [{ why: "unsaved", n: 1 }, { why: "open" }]);
    assert.ok(at.dirs.every((dir) => existsSync(dir)));
    await close();
  } finally { rmSync(at.root, { recursive: true, force: true }); }
});

test("git's own refusal is kept in the row", async () => {
  const at = home(["stuck"]);
  try {
    const { disk, close } = await opened(hostOf(at, { exec: (_c, args) => (args.includes("remove") ? { code: 128, stdout: "", stderr: "hint\nfatal: it is in the way\n" } : null) }));
    disk.remove(at.dirs);
    await until(() => item(disk, "stuck").error);
    assert.deepEqual(item(disk, "stuck").error, { text: "fatal: it is in the way" });
    assert.equal(item(disk, "stuck").removing, false);
    await close();
  } finally { rmSync(at.root, { recursive: true, force: true }); }
});

test("a removal already confirmed is finished though the window closed", async () => {
  const at = home(["going"]);
  try {
    const { disk, close } = await opened(hostOf(at));
    disk.remove(at.dirs);
    await close();
    assert.equal(existsSync(at.dirs[0]), false);
  } finally { rmSync(at.root, { recursive: true, force: true }); }
});

test("a recent size is remembered, so opening again measures nothing but checks every copy anew", async () => {
  const at = home(["one"]);
  try {
    const host = hostOf(at);
    const { disk, close } = await opened(host);
    await close();
    host.asked.length = 0;
    disk.open();
    const beat = setInterval(() => disk.seen(), 50).unref();
    const work = disk.work(host);
    await until(() => disk.listedFor === disk.openings && item(disk, "one")?.verdict);
    clearInterval(beat);
    disk.closed();
    await work;
    assert.equal(host.asked.some((c) => c.includes("patchbay-disk-measure")), false);
    assert.ok(host.asked.some((c) => c.includes("status")));
    assert.ok(item(disk, "video").kb > 0);
  } finally { rmSync(at.root, { recursive: true, force: true }); }
});

test("closing stops the measurement under way by its own process group, and what it did not finish is not remembered", async () => {
  const at = home([]);
  try {
    let stopped = false, finish;
    const host = hostOf(at, { exec: (_c, args) => {
      if (args.includes("patchbay-disk-stop")) { stopped = true; finish({ code: 143, stdout: "", stderr: "" }); return { code: 0, stdout: "", stderr: "" }; }
      return args.includes("patchbay-disk-measure") ? new Promise((done) => { finish = done; }) : null;
    } });
    const disk = new Disk();
    disk.open();
    const work = disk.work(host);
    await until(() => finish);
    disk.closed();
    await work;
    assert.equal(stopped, true);
    assert.equal(disk.sizes.size, 0);
    assert.equal(host.asked.filter((c) => c.includes("patchbay-disk-measure")).length, 1);
  } finally { rmSync(at.root, { recursive: true, force: true }); }
});

test("a window that vanished without closing counts as closed after a few seconds, so nothing is measured for nobody", () => {
  const disk = new Disk();
  disk.open(1000);
  assert.equal(disk.isOpen(2000), true);
  assert.equal(disk.isOpen(12000), false);
});

test("the stop ends the running measurement itself and leaves a stranger with the noted number alone", async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "pb-measure-")));
  const slow = join(dir, "bin");
  try {
    mkdirSync(slow);
    writeFileSync(join(slow, "taskpolicy"), "#!/bin/sh\nexec sleep 30\n", { mode: 0o755 });
    const note = join(dir, "note");
    const running = new Promise((done) => execFile("sh", measureArgs(note, dir, 0), { env: { ...process.env, PATH: `${slow}:${process.env.PATH}` } }, done));
    await until(() => existsSync(note) && spawnSync("pgrep", ["-f", "patchbay-disk-measure"]).status === 0);
    assert.equal(spawnSync("sh", stopArgs(note)).status, 0);
    await running;
    assert.deepEqual(readdirSync(dir), ["bin"]);
    writeFileSync(note, String(process.pid));
    spawnSync("sh", stopArgs(note));
    process.kill(process.pid, 0);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
