import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { builtSecretProgram } from "./secrets-build.mjs";
import {
  EXIT, askLater, cdhashOf, cli, cliLater, filesUnder, handoverSocketOf, nextAsk, otherBuild, stagedCopy, startDaemon, stopDaemon, tempDir,
  waitFor,
} from "./secrets-rig.mjs";
import { SCRIPT, WAITING, copyStore, handoverReady, installedOf, journalOf, listedOf, plainCopy, storeHolding, watchPresence } from "./secrets-adopt-rig.mjs";

const A_VALUE = "a-SENTINEL-legacy";
const B_VALUE = "b-SENTINEL-legacy\n";
const FOREIGN_WRITER = "00".repeat(20);
const INVALID_NAME = "bad name";
const SKIPPED_LINE = "patchbay-secret: STALE (+1 unnamed): not taken, left with the installed build\n";
const GO = "presence-go";

let program;
let old;
let root;
let seed;
const daemons = [];

async function seedLegacy() {
  writeFileSync(join(seed.work, "print.mjs"), SCRIPT.replace("KEY", "B"));
  const daemon = await startDaemon(old, seed.data, ["--store", `file:${seed.store}`, "--presence", "yes"]);
  try {
    const at = ["--data", seed.data];
    assert.equal(cli(old, ["add", "A", "--value-stdin", "--projects", "alpha,beta", ...at], { input: A_VALUE }).status, 0);
    const file = join(seed.work, "b.txt");
    writeFileSync(file, B_VALUE, { mode: 0o600 });
    const added = cli(old, ["add", "B", "--value-file", file, ...at]);
    assert.equal(added.status, 0, added.stderr);
    const pending = askLater(old, seed.data, ["run", ...at, "--with", "B", "--", process.execPath, "print.mjs"], { cwd: seed.work });
    const ask = await nextAsk(seed.data);
    assert.equal(cli(old, ["answer", ask.id, "always", ...at]).status, 0);
    assert.equal((await pending.done).status, 0);
  } finally {
    await stopDaemon(daemon);
  }
  storeHolding(seed.store, FOREIGN_WRITER, [INVALID_NAME, "STALE"]);
}

async function scene(name, { presence = "wait", store } = {}) {
  const dir = join(root, name);
  const data = join(dir, "data");
  mkdirSync(data, { recursive: true });
  const oldStore = join(dir, "old.json");
  if (store) store(oldStore);
  else copyStore(seed.store, oldStore);
  const daemon = await startDaemon(old, data, ["--store", `file:${oldStore}`, "--presence", presence]);
  daemons.push(daemon);
  await waitFor(() => handoverReady(data), "handover.sock");
  unlinkSync(handoverSocketOf(data));
  const from = plainCopy(old, installedOf(data));
  return { dir, data, oldStore, newStore: join(dir, "new.json"), from, daemon, staged: stagedCopy(program, data) };
}

const legacyArgs = (place, presence = "yes") => [
  "adopt", "--legacy", "--from", place.from, "--data", place.data, "--store", `file:${place.newStore}`, "--presence", presence, "--lang", "en",
];

async function legacyWatched(place, { presence = "yes", beforeGo } = {}) {
  const watch = watchPresence(place.data, beforeGo);
  try {
    const result = await cliLater(place.staged, legacyArgs(place, presence)).done;
    return { ...result, asked: watch.count() };
  } finally {
    watch.stop();
  }
}

const processArgs = () => spawnSync("/bin/ps", ["-ax", "-o", "args"], { encoding: "utf8" }).stdout;

before(async () => {
  program = await builtSecretProgram();
  root = tempDir("pbs-lg-");
  old = otherBuild(program, join(root, "old-secret"));
  seed = { work: join(root, "seed"), data: join(root, "seed", "data"), store: join(root, "seed", "store.json") };
  mkdirSync(seed.data, { recursive: true });
  await seedLegacy();
});

after(async () => {
  for (const daemon of daemons) await stopDaemon(daemon);
  if (root) rmSync(root, { recursive: true, force: true });
});

test("plan says legacy when handover.sock is absent", async () => {
  const place = await scene("pl", { presence: "no" });
  const planned = cli(place.staged, ["adopt", "--plan", ...legacyArgs(place).slice(2)]);
  assert.equal(planned.status, 0, planned.stderr);
  assert.equal(planned.stdout, "2 2 legacy\n");
  assert.equal(existsSync(place.newStore), false);
});

let carried;

test("legacy adopt carries values and projects, drops grants and asks one Touch ID per secret plus one", async () => {
  const place = await scene("mv");
  const oldBytes = readFileSync(place.oldStore);
  const seen = [];
  const adopted = await legacyWatched(place, { beforeGo: () => seen.push(processArgs()) });
  assert.equal(adopted.status, 0, adopted.stderr);
  assert.equal(adopted.stdout, "A,B\n");
  assert.equal(adopted.stderr, `${SKIPPED_LINE}secrets: 1/2 A\nsecrets: 2/2 B\n`);
  assert.equal(adopted.asked, 2);
  assert.ok(readFileSync(place.oldStore).equals(oldBytes));
  const adoptLines = journalOf(old, place.data).filter((line) => line.result === "adopted");
  assert.deepEqual(adoptLines.map((line) => [line.name, line.command]).sort(), [["A", "adopt --legacy"], ["B", "adopt --legacy"]]);
  await stopDaemon(place.daemon);
  const fresh = await startDaemon(program, place.data, ["--store", `file:${place.newStore}`, "--presence", "yes"]);
  daemons.push(fresh);
  const listed = listedOf(program, place.data).map((item) => ({ name: item.name, projects: item.projects, grants: item.grants }));
  assert.deepEqual(listed, [{ name: "A", projects: ["alpha", "beta"], grants: [] }, { name: "B", projects: [], grants: [] }]);
  const shownA = cli(program, ["show", "A", "--pipe", "--data", place.data]);
  assert.equal(shownA.stdout, `${A_VALUE}\n`, shownA.stderr);
  const pending = askLater(program, place.data, ["run", "--data", place.data, "--with", "B", "--", process.execPath, "print.mjs"], { cwd: seed.work });
  const ask = await nextAsk(place.data);
  assert.equal(cli(program, ["answer", ask.id, "once", "--data", place.data]).status, 0);
  const ran = await pending.done;
  assert.equal(ran.status, 0, ran.stderr);
  assert.equal(ran.stdout, `${B_VALUE}\n`);
  carried = { place, adopted, seen };
});

test("a readable invalid-named record planted from outside switches the list off, is still skipped unread, and the secrets move", async () => {
  const plant = (path) => {
    copyStore(seed.store, path);
    storeHolding(path, cdhashOf(old), [INVALID_NAME]);
  };
  const place = await scene("iv", { store: plant });
  const planned = cli(place.staged, ["adopt", "--plan", ...legacyArgs(place).slice(2)]);
  assert.equal(planned.stdout, "2 2 legacy 0 off\n", planned.stderr);
  const seen = [];
  const adopted = await legacyWatched(place, { beforeGo: () => seen.push(processArgs()) });
  assert.equal(adopted.status, 0, adopted.stderr);
  assert.equal(adopted.stdout, "A,B\n");
  assert.equal(adopted.stderr, `${SKIPPED_LINE}secrets: 1/2 A\nsecrets: 2/2 B\n`);
  for (const args of seen) assert.ok(!args.includes(`show ${INVALID_NAME}`));
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(place.newStore, "utf8"))).sort(), ["A", "B"]);
});

test("a value ending in a newline keeps it", () => {
  assert.ok(carried, "the legacy adopt test ran");
  const shown = cli(program, ["show", "B", "--pipe", "--data", carried.place.data]);
  assert.equal(shown.status, 0, shown.stderr);
  assert.equal(shown.stdout, `${B_VALUE}\n`);
});

test("an unreadable name and an invalid name are skipped and reported, never shown", () => {
  assert.ok(carried, "the legacy adopt test ran");
  assert.ok(carried.adopted.stderr.startsWith(SKIPPED_LINE));
  assert.ok(!carried.adopted.stderr.includes(INVALID_NAME));
  assert.ok(!/secrets: \d+\/\d+ STALE/.test(carried.adopted.stderr));
  assert.equal(carried.adopted.asked, 2);
  for (const listedArgs of carried.seen) assert.ok(!listedArgs.includes("show STALE") && !listedArgs.includes(`show ${INVALID_NAME}`));
});

test("no value in argv of any child", () => {
  assert.ok(carried, "the legacy adopt test ran");
  assert.equal(carried.seen.length, 2);
  assert.match(carried.seen[0], /patchbay-secret show A --pipe --data /);
  assert.match(carried.seen[1], /patchbay-secret show B --pipe --data /);
  for (const listedArgs of carried.seen) {
    for (const value of [A_VALUE, B_VALUE.trim()]) assert.ok(!listedArgs.includes(value), value);
  }
  const files = filesUnder(carried.place.dir).filter((file) => ![carried.place.oldStore, carried.place.newStore].includes(file));
  assert.ok(files.includes(join(carried.place.data, "secrets", "journal.jsonl")), "the journal is checked");
  for (const file of files) {
    const text = readFileSync(file, "latin1");
    for (const value of [A_VALUE, B_VALUE.trim()]) assert.ok(!text.includes(value), file);
  }
  for (const value of [A_VALUE, B_VALUE.trim()]) {
    assert.ok(!carried.adopted.stdout.includes(value) && !carried.adopted.stderr.includes(value), value);
  }
});

test("stopping at secret k of N stores nothing", async () => {
  const place = await scene("st");
  const oldBytes = readFileSync(place.oldStore);
  const adopted = await legacyWatched(place, { beforeGo: (count) => { if (count === 2) place.daemon.child.kill("SIGTERM"); } });
  assert.equal(adopted.status, EXIT.unavailable, adopted.stderr);
  assert.match(adopted.stderr, /secrets: 2\/2 B\n/);
  assert.equal(adopted.stdout, "");
  assert.equal(existsSync(place.newStore), false);
  assert.ok(readFileSync(place.oldStore).equals(oldBytes));
});

test("a cancelled show stores nothing", async () => {
  const place = await scene("cs", { presence: "no" });
  const oldBytes = readFileSync(place.oldStore);
  const adopted = await legacyWatched(place);
  assert.equal(adopted.status, EXIT.refused, adopted.stderr);
  assert.match(adopted.stderr, /secrets: 1\/2 A\npatchbay-secret: A: cancelled\n$/);
  assert.equal(adopted.stdout, "");
  assert.equal(existsSync(place.newStore), false);
  assert.ok(readFileSync(place.oldStore).equals(oldBytes));
});

test("a cancelled own Touch ID runs no show", async () => {
  const place = await scene("co");
  const adopted = await legacyWatched(place, { presence: "no" });
  assert.equal(adopted.status, EXIT.refused, adopted.stderr);
  assert.equal(adopted.asked, 0);
  assert.equal(adopted.stderr, `${SKIPPED_LINE}patchbay-secret: cancelled\n`);
  assert.equal(adopted.stdout, "");
  assert.equal(existsSync(place.newStore), false);
});

test("a project change between list and the second list stores nothing", async () => {
  const place = await scene("pc", { presence: "yes" });
  const running = cliLater(place.staged, legacyArgs(place, "wait"));
  await waitFor(() => existsSync(join(place.data, WAITING)), "adopt's own Touch ID");
  const changed = cli(old, ["projects", "A", "gamma", "--data", place.data]);
  assert.equal(changed.status, 0, changed.stderr);
  writeFileSync(join(place.data, GO), "");
  const adopted = await running.done;
  assert.equal(adopted.status, EXIT.software, adopted.stderr);
  assert.match(adopted.stderr, /secrets: 2\/2 B\npatchbay-secret: the secrets changed during the update; run it again\n$/);
  assert.equal(adopted.stdout, "");
  assert.equal(existsSync(place.newStore), false);
});

test("a record that appears in the installed build while the values are read stores nothing", async () => {
  const place = await scene("lt");
  const late = (count) => { if (count === 2) storeHolding(place.oldStore, FOREIGN_WRITER, ["LATE"]); };
  const oldEntries = JSON.parse(readFileSync(place.oldStore, "utf8"));
  const adopted = await legacyWatched(place, { beforeGo: late });
  assert.equal(adopted.status, EXIT.software, adopted.stderr);
  assert.equal(adopted.asked, 2);
  assert.match(adopted.stderr, /secrets: 2\/2 B\npatchbay-secret: the secrets changed during the update; run it again\n$/);
  assert.equal(adopted.stdout, "");
  assert.equal(existsSync(place.newStore), false);
  const { LATE, ...rest } = JSON.parse(readFileSync(place.oldStore, "utf8"));
  assert.equal(LATE.writer, FOREIGN_WRITER);
  assert.deepEqual(rest, oldEntries);
});

test("an installed build holding no readable secret and a new store holding none adopt nothing and ask nothing", async () => {
  const place = await scene("em", { store: (path) => storeHolding(path, FOREIGN_WRITER, ["STALE"]) });
  const adopted = await legacyWatched(place, { presence: "no" });
  assert.equal(adopted.status, 0, adopted.stderr);
  assert.equal(adopted.stdout, "\n");
  assert.equal(adopted.stderr, "patchbay-secret: STALE: not taken, left with the installed build\n");
  assert.equal(adopted.asked, 0);
  assert.equal(existsSync(place.newStore), false);
});

test("--legacy goes alone: with --plan or --verify it is a usage error that asks nothing", async () => {
  const place = await scene("us", { presence: "no" });
  for (const extra of [["--plan"], ["--verify", "--names", "A"]]) {
    const refused = cli(place.staged, [...legacyArgs(place), ...extra]);
    assert.equal(refused.status, EXIT.usage, refused.stderr);
    assert.equal(refused.stderr, "patchbay-secret: give one of --plan, --verify and --legacy\n");
  }
  assert.equal(existsSync(place.newStore), false);
});
