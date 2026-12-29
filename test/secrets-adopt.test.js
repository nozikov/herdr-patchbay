import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { chmodSync, existsSync, linkSync, mkdirSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { builtSecretProgram } from "./secrets-build.mjs";
import {
  EXIT, cdhashOf, cli, filesUnder, handoverSocketOf, otherBuild, signedCopy, socketOf, stagedCopy, startDaemon,
  stopDaemon, tempDir, waitFor,
} from "./secrets-rig.mjs";
import {
  adoptArgs, adoptWatched, copyStore, handoverReady, installedOf, journalOf, listedOf, movedNames, plainCopy, plantedStore, seedStore, shapeOf,
  storeHolding,
} from "./secrets-adopt-rig.mjs";

const TOKEN = "s3cr3t-SENTINEL-adopt";
const KEY = "k3y-SENTINEL-adopt";
const ADOPTED_LINE = "KEY,TOKEN\n";

let program;
let old;
let root;
let seed;
const daemons = [];

async function scene(name, { presence = "wait", store, linked = false } = {}) {
  const dir = join(root, name);
  mkdirSync(join(dir, "data"), { recursive: true });
  const reach = linked ? join(root, `${name}-l`) : dir;
  if (linked) symlinkSync(dir, reach);
  const oldStore = join(dir, "old.json");
  if (store) store(oldStore);
  else copyStore(seed.store, oldStore);
  const data = join(reach, "data");
  const daemon = await startDaemon(old, data, ["--store", `file:${oldStore}`, "--presence", presence]);
  daemons.push(daemon);
  await waitFor(() => handoverReady(data), "handover.sock");
  const from = plainCopy(old, installedOf(data));
  return { dir, data, real: join(dir, "data"), oldStore, newStore: join(dir, "new.json"), from, daemon };
}

before(async () => {
  program = await builtSecretProgram();
  root = tempDir("pbs-ad-");
  old = otherBuild(program, join(root, "old-secret"));
  seed = { work: join(root, "seed"), data: join(root, "seed", "data"), store: join(root, "seed", "store.json") };
  mkdirSync(seed.data, { recursive: true });
  await seedStore(old, seed, { token: TOKEN, key: KEY });
});

after(async () => {
  for (const daemon of daemons) await stopDaemon(daemon);
  if (root) rmSync(root, { recursive: true, force: true });
});

test("plan counts readable and unreadable names and says handover, and asks no Touch ID", async () => {
  const place = await scene("pl", { presence: "no" });
  const staged = stagedCopy(program, place.data);
  const planned = () => cli(staged, ["adopt", "--plan", ...adoptArgs(place).slice(1)]);
  const first = planned();
  assert.equal(first.status, 0, first.stderr);
  assert.equal(first.stdout, "2 1 handover\n");
  unlinkSync(handoverSocketOf(place.data));
  assert.equal(planned().stdout, "2 1 legacy\n");
  await stopDaemon(place.daemon);
  const down = planned();
  assert.equal(down.status, EXIT.unavailable);
  assert.match(down.stderr, /^patchbay-secret: the installed program's list failed/);
  assert.equal(existsSync(place.newStore), false);
});

let moved;

test("adopt moves every record with its projects and grants after one Touch ID on each side, and the new daemon gives them", async () => {
  const place = await scene("mv");
  const oldBytes = readFileSync(place.oldStore);
  const listedBefore = shapeOf(listedOf(old, place.data).filter((item) => !item.unreadable));
  const adopted = await adoptWatched(stagedCopy(program, place.data), place);
  assert.equal(adopted.status, 0, adopted.stderr);
  assert.equal(adopted.stdout, ADOPTED_LINE);
  assert.equal(adopted.stderr, "");
  assert.equal(adopted.asked, 1);
  assert.deepEqual(movedNames(old, place.data).sort(), ["KEY", "TOKEN"]);
  const adoptLines = journalOf(old, place.data).filter((line) => line.result === "adopted");
  assert.deepEqual(adoptLines.map((line) => [line.name, line.command]).sort(), [["KEY", "adopt"], ["TOKEN", "adopt"]]);
  assert.ok(readFileSync(place.oldStore).equals(oldBytes));
  await stopDaemon(place.daemon);
  const fresh = await startDaemon(program, place.data, ["--store", `file:${place.newStore}`, "--presence", "yes"]);
  daemons.push(fresh);
  assert.deepEqual(shapeOf(listedOf(program, place.data)), listedBefore);
  assert.ok(listedBefore.find((item) => item.name === "KEY").grants.length === 1);
  const granted = cli(program, ["run", "--data", place.data, "--with", "KEY", "--", process.execPath, "print.mjs"], { cwd: seed.work });
  assert.equal(granted.status, 0, granted.stderr);
  assert.equal(granted.stdout, `${KEY}\n`);
  moved = { place, adopted, staged: stagedCopy(program, place.data) };
});

test("neither value is in adopt's stdout or stderr, the journal, or any file under the data folder but the test stores", () => {
  assert.ok(moved, "the adopt test ran");
  const files = filesUnder(moved.place.dir).filter((file) => ![moved.place.oldStore, moved.place.newStore].includes(file));
  assert.ok(files.includes(join(moved.place.data, "secrets", "journal.jsonl")), "the journal is checked");
  for (const file of files) {
    const text = readFileSync(file, "latin1");
    for (const value of [TOKEN, KEY]) assert.ok(!text.includes(value), file);
  }
  for (const value of [TOKEN, KEY]) {
    assert.ok(!moved.adopted.stdout.includes(value) && !moved.adopted.stderr.includes(value), value);
  }
});

test("verify passes for adopted names and fails, naming it, for a missing one; the same through the running issuer", () => {
  assert.ok(moved, "the adopt test ran");
  const verify = (extra) => cli(moved.staged, ["adopt", "--verify", ...extra, ...adoptArgs(moved.place).slice(3)]);
  assert.equal(verify(["--names", "KEY,TOKEN"]).status, 0);
  const missing = verify(["--names", "KEY,GONE"]);
  assert.equal(missing.status, EXIT.software);
  assert.equal(missing.stderr, "patchbay-secret: GONE: not readable in this build\n");
  assert.equal(verify(["--listed", "--names", "KEY,TOKEN"]).status, 0, verify(["--listed", "--names", "KEY,TOKEN"]).stderr);
  const unlisted = verify(["--listed", "--names", "TOKEN,STALE"]);
  assert.equal(unlisted.status, EXIT.software);
  assert.equal(unlisted.stderr, "patchbay-secret: STALE: not listed as readable\n");
});

test("a cancelled Touch ID on the giving side stores nothing", async () => {
  const place = await scene("gn", { presence: "no" });
  const adopted = await adoptWatched(stagedCopy(program, place.data), place);
  assert.equal(adopted.status, EXIT.refused);
  assert.equal(adopted.stderr, "patchbay-secret: handover: cancelled\n");
  assert.equal(adopted.stdout, "");
  assert.equal(existsSync(place.newStore), false);
  assert.deepEqual(movedNames(old, place.data), []);
});

test("a cancelled Touch ID on the receiving side stores nothing", async () => {
  const place = await scene("tn");
  const adopted = await adoptWatched(stagedCopy(program, place.data), place, ["--presence", "no"]);
  assert.equal(adopted.status, EXIT.refused);
  assert.equal(adopted.stderr, "patchbay-secret: cancelled\n");
  assert.equal(adopted.asked, 1);
  assert.equal(existsSync(place.newStore), false);
  assert.ok(journalOf(old, place.data).every((line) => line.result !== "adopted"));
});

test("adopt refuses a daemon that is not the --from program and sends a planted listener nothing", async () => {
  const third = signedCopy(old, join(root, "th", "third-secret"));
  assert.notEqual(cdhashOf(third), cdhashOf(old));
  const thirdData = join(root, "th", "data");
  daemons.push(await startDaemon(third, thirdData, ["--store", "memory", "--presence", "wait"]));
  await waitFor(() => handoverReady(thirdData), "the third handover.sock");
  const routed = join(root, "rt", "data");
  mkdirSync(join(routed, "secrets"), { recursive: true });
  linkSync(handoverSocketOf(thirdData), handoverSocketOf(routed));
  const place = { data: routed, from: plainCopy(old, installedOf(routed)), newStore: join(root, "rt", "new.json") };
  const refused = await adoptWatched(stagedCopy(program, routed), place, [], thirdData);
  assert.equal(refused.status, EXIT.unavailable);
  assert.match(refused.stderr, /^patchbay-secret: the program on the handover socket is not /);
  assert.equal(refused.asked, 0);
  assert.deepEqual(movedNames(third, thirdData), []);

  const planted = join(root, "pt", "data");
  mkdirSync(join(planted, "secrets"), { recursive: true, mode: 0o700 });
  let received = 0;
  const listener = net.createServer((socket) => socket.on("data", (chunk) => { received += chunk.length; }));
  await new Promise((resolve) => listener.listen(handoverSocketOf(planted), resolve));
  try {
    const target = { data: planted, from: plainCopy(old, installedOf(planted)), newStore: join(root, "pt", "new.json") };
    const result = await adoptWatched(stagedCopy(program, planted), target);
    assert.equal(result.status, EXIT.unavailable);
    assert.equal(received, 0);
    assert.equal(existsSync(target.newStore), false);
  } finally {
    await new Promise((resolve) => listener.close(resolve));
  }
});

test("adopt refuses a record holding a planted grant as planted, names it, and stores nothing", async () => {
  const place = await scene("pg", { store: (path) => plantedStore(path, cdhashOf(old), TOKEN) });
  const adopted = await adoptWatched(stagedCopy(program, place.data), place);
  assert.equal(adopted.status, EXIT.refused);
  assert.equal(
    adopted.stderr,
    "patchbay-secret: B: planted\npatchbay-secret: a record holds an \"Always\" the issuer never wrote: revoke that secret's \"Always\" on the settings page of Patchbay (or patchbay-secret revoke ID) and run the update again\n",
  );
  assert.equal(existsSync(place.newStore), false);
});

test("a data folder reached through a symlinked parent still hands over", async () => {
  const place = await scene("ln", { linked: true });
  const adopted = await adoptWatched(stagedCopy(program, place.real), place);
  assert.equal(adopted.status, 0, adopted.stderr);
  assert.equal(adopted.stdout, ADOPTED_LINE);
  assert.equal(adopted.asked, 1);
});

test("a store that cannot be written is NOT adopted, exits 70 and leaves no new store", async () => {
  const place = await scene("uw");
  const target = { ...place, newStore: join(place.dir, "missing", "new.json") };
  const adopted = await adoptWatched(stagedCopy(program, place.data), target);
  assert.equal(adopted.status, EXIT.software);
  assert.equal(adopted.stderr, "patchbay-secret: store: NOT adopted\n");
  assert.equal(existsSync(join(place.dir, "missing")), false);
  assert.ok(journalOf(old, place.data).every((line) => line.result !== "adopted"));
});

const SUN_PATH_LIMIT = 103;

test("records this build already holds that were not handed are kept byte for byte, named on a kept line, and the giver is untouched", async () => {
  const place = await scene("hd");
  const staged = stagedCopy(program, place.data);
  storeHolding(place.newStore, cdhashOf(staged), ["EXTRA"]);
  storeHolding(place.newStore, "00".repeat(20), ["OTHER"]);
  const entryOf = (name) => JSON.parse(readFileSync(place.newStore, "utf8"))[name];
  const extraBefore = entryOf("EXTRA");
  const otherBefore = entryOf("OTHER");
  const giverBytes = readFileSync(place.oldStore);
  const adopted = await adoptWatched(staged, place, ["--presence", "wait"]);
  assert.equal(adopted.status, 0, adopted.stderr);
  assert.equal(adopted.stdout, `${ADOPTED_LINE}kept: EXTRA\n`);
  assert.equal(adopted.stderr, "");
  assert.equal(adopted.asked, 2);
  assert.deepEqual(entryOf("EXTRA"), extraBefore);
  assert.deepEqual(entryOf("OTHER"), otherBefore);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(place.newStore, "utf8"))).sort(), ["EXTRA", "KEY", "OTHER", "TOKEN"]);
  assert.ok(readFileSync(place.oldStore).equals(giverBytes));
  const journal = journalOf(old, place.data);
  assert.ok(journal.every((line) => line.name !== "EXTRA" && line.name !== "OTHER"));
  assert.ok(!JSON.stringify(journal).includes("held-value"));
});

test("an empty giver and a new store holding one record ask one Touch ID to keep it, exit 0 and change nothing", async () => {
  const place = await scene("ek", { store: (path) => storeHolding(path, cdhashOf(old), []) });
  const staged = stagedCopy(program, place.data);
  storeHolding(place.newStore, cdhashOf(staged), ["EXTRA"]);
  const heldBytes = readFileSync(place.newStore);
  const giverBytes = readFileSync(place.oldStore);
  const adopted = await adoptWatched(staged, place, ["--presence", "wait"]);
  assert.equal(adopted.status, 0, adopted.stderr);
  assert.equal(adopted.stdout, "\nkept: EXTRA\n");
  assert.equal(adopted.asked, 1);
  assert.ok(readFileSync(place.newStore).equals(heldBytes));
  assert.ok(readFileSync(place.oldStore).equals(giverBytes));
});

test("adopt has no --drop: it is an unknown option, asks nothing and leaves the new store as it was", async () => {
  const place = await scene("dg");
  const staged = stagedCopy(program, place.data);
  storeHolding(place.newStore, cdhashOf(staged), ["EXTRA"]);
  const held = readFileSync(place.newStore);
  const dropped = await adoptWatched(staged, place, ["--drop", "EXTRA"]);
  assert.equal(dropped.status, EXIT.usage);
  assert.equal(dropped.stderr, "patchbay-secret: unknown option --drop\n");
  assert.equal(dropped.stdout, "");
  assert.equal(dropped.asked, 0);
  assert.ok(readFileSync(place.newStore).equals(held));
});

test("a read-back that holds a name beyond the handed ones is NOT adopted and the new store keeps none of this run's names", async () => {
  const place = await scene("rb");
  const staged = stagedCopy(program, place.data);
  const growDuringOwnTouchID = (count) => {
    if (count === 2) storeHolding(place.newStore, cdhashOf(staged), ["EXTRA"]);
  };
  const adopted = await adoptWatched(staged, place, ["--presence", "wait"], place.data, growDuringOwnTouchID);
  assert.equal(adopted.status, EXIT.software, adopted.stderr);
  assert.equal(adopted.stderr, "patchbay-secret: EXTRA: read back differs: NOT adopted\n");
  assert.equal(adopted.asked, 2);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(place.newStore, "utf8"))), ["EXTRA"]);
  assert.ok(journalOf(old, place.data).every((line) => line.result !== "adopted"));
});

test("a failed store leaves an entry of another writer under a handed name untouched and reports nothing left behind", async () => {
  const place = await scene("fw");
  const locked = join(place.dir, "ro");
  mkdirSync(locked);
  const target = { ...place, newStore: join(locked, "new.json") };
  storeHolding(target.newStore, "00".repeat(20), ["KEY"]);
  const untouched = readFileSync(target.newStore);
  chmodSync(locked, 0o500);
  try {
    const adopted = await adoptWatched(stagedCopy(program, place.data), target);
    assert.equal(adopted.status, EXIT.software);
    assert.equal(adopted.stderr, "patchbay-secret: store: NOT adopted\n");
    assert.ok(readFileSync(target.newStore).equals(untouched));
  } finally {
    chmodSync(locked, 0o700);
  }
});

test("a daemon whose handover socket would not fit still serves issuer.sock, plan says legacy and adopt says the handover is not available", async () => {
  const base = join(root, "lg");
  let data = join(base, "d");
  while (socketOf(data).length < SUN_PATH_LIMIT) data += "d";
  assert.equal(socketOf(data).length, SUN_PATH_LIMIT);
  assert.ok(handoverSocketOf(data).length > SUN_PATH_LIMIT);
  mkdirSync(data, { recursive: true });
  const oldStore = join(base, "old.json");
  copyStore(seed.store, oldStore);
  const daemon = await startDaemon(old, data, ["--store", `file:${oldStore}`, "--presence", "no"]);
  daemons.push(daemon);
  await waitFor(() => daemon.output().includes("no handover on update"), "the daemon's note");
  assert.match(daemon.output(), /^patchbay-secret: no handover on update: the socket path is too long: /m);
  assert.equal(existsSync(handoverSocketOf(data)), false);
  const place = { data, from: plainCopy(old, installedOf(data)), newStore: join(base, "new.json") };
  const staged = stagedCopy(program, data);
  const planned = cli(staged, ["adopt", "--plan", ...adoptArgs(place).slice(1)]);
  assert.equal(planned.stdout, "2 1 legacy\n", planned.stderr);
  const adopted = await adoptWatched(staged, place);
  assert.equal(adopted.status, EXIT.unavailable);
  assert.equal(adopted.stderr, "patchbay-secret: the handover is not available: the installed program offers no handover socket\n");
  assert.equal(existsSync(place.newStore), false);
});

test("adopt --expect refuses before any Touch ID or read when a record turned unreadable after the plan, on both paths", async () => {
  const place = await scene("ex");
  const staged = stagedCopy(program, place.data);
  for (const bad of [["--expect", "x"], ["--expect", "-1"], ["--plan", "--expect", "2"]]) {
    assert.equal(cli(staged, adoptArgs(place, bad)).status, EXIT.usage, bad.join(" "));
  }
  const entries = JSON.parse(readFileSync(place.oldStore, "utf8"));
  entries.TOKEN.writer = "00".repeat(20);
  writeFileSync(place.oldStore, JSON.stringify(entries));
  for (const extra of [["--expect", "2"], ["--legacy", "--expect", "2"]]) {
    const adopted = await adoptWatched(staged, place, extra);
    assert.equal(adopted.status, EXIT.software, adopted.stderr);
    assert.equal(adopted.stderr, "patchbay-secret: the installed program's readable secrets changed between the plan and the move (2 planned, 1 now): NOT adopted; run the update again\n");
    assert.equal(adopted.asked, 0);
    assert.equal(adopted.stdout, "");
    assert.equal(existsSync(place.newStore), false);
  }
  const fits = await adoptWatched(staged, place, ["--expect", "1"]);
  assert.equal(fits.status, 0, fits.stderr);
  assert.equal(fits.stdout, "KEY\n");
});
