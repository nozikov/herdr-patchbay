import { test } from "node:test";
import assert from "node:assert/strict";
import { Disk } from "../io/engine.js";
import { keepError } from "../io/errors.js";

const ROOT = "/u/.herdr", ONE = `${ROOT}/worktrees/app/one`, TWO = `${ROOT}/worktrees/app/two`, REPO = "/u/app";
const LOST = () => new Promise(() => {});
const ok = (stdout = "") => ({ code: 0, stdout, stderr: "" });
const DF = ok("head\n/dev/disk1 1000 1 500 50% /\n");
const LIST = ok(`${ONE}\n${TWO}\n--\n--\n--\n`);
const GIT = {
  "--show-toplevel": (at) => at, "--git-common-dir": () => `${REPO}/.git`, "--git-path": () => `${REPO}/.git`,
  list: () => [REPO, ONE, TWO].map((at, i) => `worktree ${at}\nHEAD abc\nbranch refs/heads/${i ? at.split("/").pop() : "main"}\n`).join("\n"),
};

function answerOf(command, args) {
  if (command === "df") return DF;
  if (command === "lsof") return ok("p1\ncx\nfcwd\nn/\n");
  if (isListing(args)) return LIST;
  if (command === "sh" && args.includes("patchbay-disk-measure")) return ok(`700000\t${args[4]}\n`);
  if (command === "sh" && args.includes("patchbay-disk-stop")) return ok();
  if (command === "sh") return ok("5 0");
  const key = Object.keys(GIT).find((one) => args.includes(one));
  if (key) return ok(GIT[key](args[1]));
  return args.includes("for-each-ref") ? ok("refs/heads/main\n") : ok();
}
const isListing = (args) => args.includes("patchbay-disk") && args.at(-1) === ROOT;
const isMeasure = (args) => args.includes("patchbay-disk-measure");

function stand(t, lost) {
  const real = Date.now, disk = new Disk(), reports = [], asked = [];
  let skew = 0;
  Date.now = () => real() + skew;
  t.after(() => { Date.now = real; disk.closed(); });
  const host = {
    root: ROOT, home: "/u", tmp: "/tmp", report: (entry) => reports.push(entry),
    exec: (command, args) => { asked.push([command, ...args]); return lost(command, args) ? LOST() : Promise.resolve(answerOf(command, args)); },
    names: async () => (lost("names", []) ? LOST() : { worlds: [], worldNames: {} }),
    sources: async () => (lost("sources", []) ? LOST() : { board: { cards: [] }, store: "{\"records\":{}}", terminals: [] }),
    sleep: (ms) => new Promise((done) => { skew += ms; disk.seen(); setImmediate(done); }),
  };
  return { disk, host, reports, asked, waited: () => skew };
}

async function until(what) {
  for (let i = 0; i < 20000; i++) { if (what()) return; await new Promise((done) => setImmediate(done)); }
  assert.fail(`never: ${what}`);
}
const settled = (disk) => disk.placedFor === disk.openings && disk.items.every((item) => item.verdict && (item.kb != null || item.sizeFailed));

test("the free space is shown while who works where is still not answered", async (t) => {
  const { disk, host } = stand(t, (command) => command === "lsof");
  disk.open();
  disk.work(host);
  await until(() => disk.listed && disk.space);
  assert.deepEqual([disk.items.length, disk.placedFor], [2, 0]);
});

test("a lost answer to lsof holds the window no longer than its limit, offers no removal, and is written down", async (t) => {
  const { disk, host, reports, waited } = stand(t, (command) => command === "lsof");
  disk.open();
  disk.work(host);
  await until(() => settled(disk));
  assert.ok(waited() < 80000);
  assert.deepEqual(disk.items.map((item) => item.verdict.why), ["unknown", "unknown"]);
  assert.equal(disk.failed.programs, true);
  assert.deepEqual(reports.map(({ what, isLost }) => [what, isLost]), [["lsof", true]]);
});

test("a lost answer to df, to find, to du or to the reading of a file ends by its own limit and the rest is shown", async (t) => {
  for (const [name, lost, failed] of [
    ["df", (command) => command === "df", { space: true, folders: false, programs: false }],
    ["find", (_c, args) => isListing(args), { space: false, folders: true, programs: false }],
    ["du", (_c, args) => isMeasure(args), { space: false, folders: false, programs: false }],
    ["config.json", (command) => command === "names", { space: false, folders: false, programs: false }],
    ["sessions.json", (command) => command === "sources", { space: false, folders: false, programs: false }],
  ]) {
    const { disk, host, reports } = stand(t, lost);
    disk.open();
    disk.work(host);
    await until(() => settled(disk) && reports.length);
    await until(() => Object.keys(failed).every((key) => disk.failed[key] === failed[key]));
    assert.equal(reports[0].what, name);
    assert.equal(disk.listed, name !== "find");
    if (name === "du") assert.ok(disk.items.every((item) => item.sizeFailed && item.kb === null));
    if (name === "sessions.json") assert.ok(disk.items.every((item) => item.verdict.why === "unknown"));
    disk.closed();
  }
});

test("the next opening, or Try again, starts anew at once though the last look still waits for a lost answer", async (t) => {
  for (const anew of ["open", "again"]) {
    let isLost = true;
    const { disk, host, waited, reports } = stand(t, (command) => command === "lsof" && isLost);
    disk.open();
    disk.work(host);
    await until(() => disk.listed);
    isLost = false;
    const from = waited();
    disk[anew]();
    disk.work(host);
    await until(() => settled(disk));
    assert.ok(waited() - from < 30000);
    assert.deepEqual(disk.items.map((item) => item.verdict.why), ["ready", "ready"]);
    assert.deepEqual(reports, []);
    disk.closed();
  }
});

test("a list that failed keeps the folders known before, but none of them may be removed until it is asked about again", async (t) => {
  let isLost = false;
  const { disk, host } = stand(t, (command, args) => isLost && (isListing(args) || command === "lsof"));
  disk.open();
  disk.work(host);
  await until(() => settled(disk));
  isLost = true;
  disk.again();
  await until(() => settled(disk) && disk.failed.programs);
  assert.deepEqual(disk.items.map((item) => item.verdict.why), ["unknown", "unknown"]);
  assert.equal(disk.failed.folders, true);
});

test("a removal without an answer says that it is not known, and the next one goes on", async (t) => {
  const { disk, host, asked } = stand(t, (_c, args) => args.includes("remove") && args.includes(ONE));
  disk.open();
  disk.work(host);
  await until(() => settled(disk));
  disk.remove([ONE, TWO]);
  await until(() => disk.items.length === 1 && disk.items[0].error);
  assert.deepEqual([disk.items[0].id, disk.items[0].error, disk.items[0].removing], [ONE, { silent: true }, false]);
  assert.equal(asked.filter((c) => c.includes("remove")).length, 2);
});

test("a removal whose worker was cut short is taken up again with every check", async (t) => {
  const { disk, host, asked } = stand(t, () => false);
  disk.open();
  Object.assign(disk, { going: ONE, items: [{ id: ONE, kind: "copy", kb: 1, removing: true }] });
  disk.work(host);
  await until(() => asked.some((c) => c.includes("remove")));
  const before = asked.slice(0, asked.findIndex((c) => c.includes("remove")));
  assert.ok(before.some(([command]) => command === "lsof") && before.some((c) => c.includes("status")));
});

test("what a closing window had left to remove is removed by another copy that never saw the list, after every check", async (t) => {
  const { disk, host, asked } = stand(t, () => false);
  disk.queue = [TWO];
  disk.going = ONE;
  const { ids } = disk.handOver();
  assert.deepEqual([ids, disk.queue, disk.going], [[ONE, TWO], [], null]);
  const other = new Disk();
  other.takeOver([...ids, "/u/precious"]);
  await other.work(host);
  assert.deepEqual(asked.filter((c) => c.includes("remove")).map((c) => c.at(-1)), [ONE, TWO]);
});

test("errors are kept beside those of another copy, the newest fifty, and a spoiled file starts over", async () => {
  const files = { a: "spoiled" };
  let isStale = true;
  const io = { path: "a", read: async (path) => files[path] ?? null, write: async (path, text, was) => {
    if (isStale) { isStale = false; throw new Error("stale"); }
    assert.equal(files[path], was);
    files[path] = text;
  } };
  for (let at = 0; at < 60; at++) assert.equal(await keepError({ at }, io), true);
  const kept = JSON.parse(files.a);
  assert.deepEqual([kept.length, kept[0].at, kept.at(-1).at], [50, 10, 59]);
});
