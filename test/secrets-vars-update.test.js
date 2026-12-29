import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { builtSecretProgram } from "./secrets-build.mjs";
import {
  EXIT, cli, cliLater, handoverSocketOf, listFileOf, listOf, otherBuild, overwriteList, stagedCopy, startDaemon, stopDaemon, tempDir,
  varsScriptOf, waitFor,
} from "./secrets-rig.mjs";
import { adoptArgs, adoptWatched, handoverReady, installedOf, journalOf, plainCopy, seedVariables, watchPresence } from "./secrets-adopt-rig.mjs";

const INFO = fileURLToPath(new URL("../scripts/Patchbay.Info.plist", import.meta.url));
const SECRET = "s3cr3t-SENTINEL-update";
const JIRA = "https://jira.example";
const MAIL = "smtp.example";
const SECRETS = [["S", SECRET]];
const VARIABLES = [["J", JIRA], ["K", MAIL]];
const WAITING = "presence-waiting";
const TODAYS_LIST = '{"ok":true,"secrets":[{"grants":[],"lastGiven":null,"name":"S","projects":[],"unreadable":false}]}';

let program;
let old;
let root;
let count = 0;
const daemons = [];

async function oldDaemon(place, presence = "wait") {
  place.daemon = await startDaemon(old, place.data, ["--store", `file:${place.store}`, "--presence", presence]);
  daemons.push(place.daemon);
  await waitFor(() => handoverReady(place.data), "handover.sock");
}

async function scene({ variables = VARIABLES, presence = "wait" } = {}) {
  count += 1;
  const dir = join(root, `u${count}`);
  const data = join(dir, "d");
  mkdirSync(data, { recursive: true });
  const place = { dir, data, store: join(dir, "old.json"), newStore: join(dir, "new.json") };
  await seedVariables(old, place, SECRETS, variables);
  await oldDaemon(place, presence);
  place.from = plainCopy(old, installedOf(data));
  place.staged = stagedCopy(program, data);
  return place;
}

const planned = (place) => cli(place.staged, ["adopt", "--plan", ...adoptArgs(place).slice(1)]);
const verifyArgs = (place, extra) => ["adopt", "--verify", ...extra, ...adoptArgs(place).slice(3)];
const varsOf = (binary, data) => JSON.parse(cli(binary, ["vars", "--data", data]).stdout).variables;
const legacyArgs = (place) => ["adopt", "--legacy", "--from", place.from, ...adoptArgs(place).slice(3)];

before(async () => {
  program = await builtSecretProgram();
  root = tempDir("pbs-vu-");
  old = otherBuild(program, join(root, "old-secret"));
});

after(async () => {
  for (const daemon of daemons) await stopDaemon(daemon);
  if (root) rmSync(root, { recursive: true, force: true });
});

test("plan says R U handover V and asks nothing", async () => {
  const place = await scene({ presence: "no" });
  const plan = planned(place);
  assert.equal(plan.status, 0, plan.stderr);
  assert.equal(plan.stdout, "1 0 handover 2\n");
  assert.equal(existsSync(join(place.data, WAITING)), false);
  assert.equal(existsSync(place.newStore), false);
});

function todaysProgram(place) {
  const app = join(place.data, "secrets", "bin", "Patchbay.app");
  mkdirSync(dirname(installedOf(place.data)), { recursive: true });
  writeFileSync(installedOf(place.data), `#!/bin/zsh\nprint -r -- '${TODAYS_LIST}'\n`, { mode: 0o755 });
  copyFileSync(INFO, join(app, "Contents", "Info.plist"));
  assert.equal(cli("/usr/bin/plutil", ["-remove", "CFBundleIconFile", join(app, "Contents", "Info.plist")]).status, 0);
  const signed = cli("/usr/bin/codesign", ["-s", "-", "-o", "runtime", "--force", app]);
  assert.equal(signed.status, 0, signed.stderr);
  return installedOf(place.data);
}

test("a giver that does not know variables (a list without the variables field) plans three words: V = 0, not off", async () => {
  count += 1;
  const data = join(root, `u${count}`, "d");
  mkdirSync(join(data, "secrets"), { recursive: true, mode: 0o700 });
  const place = { data, newStore: join(root, `u${count}`, "new.json") };
  place.from = todaysProgram(place);
  place.staged = stagedCopy(program, data);
  const listener = net.createServer(() => {});
  await new Promise((resolve) => listener.listen(handoverSocketOf(data), resolve));
  try {
    const plan = planned(place);
    assert.equal(plan.status, 0, plan.stderr);
    assert.equal(plan.stdout, "1 0 handover\n");
  } finally {
    await new Promise((resolve) => listener.close(resolve));
  }
});

let moved;

test("adopt moves the variables with their times; the new daemon lists them and writes vars.sh at its start", async () => {
  const place = await scene();
  const earlier = varsOf(old, place.data);
  const oldList = readFileSync(listFileOf(place.store));
  const oldScript = readFileSync(varsScriptOf(place.data));
  const adopted = await adoptWatched(place.staged, place, ["--expect", "1", "--expect-variables", "2"]);
  assert.equal(adopted.status, 0, adopted.stderr);
  assert.equal(adopted.stdout, "S\nvariables: J,K\n");
  assert.equal(adopted.stderr, "");
  assert.equal(adopted.asked, 1);
  const lines = journalOf(old, place.data).map((line) => [line.name, line.result]);
  for (const line of [["S", "moved"], ["J", "moved-variable"], ["K", "moved-variable"], ["S", "adopted"], ["J", "adopted-variable"], ["K", "adopted-variable"]]) {
    assert.ok(lines.some((each) => each[0] === line[0] && each[1] === line[1]), line.join(" "));
  }
  assert.ok(!JSON.stringify(journalOf(old, place.data)).includes(JIRA));
  assert.ok(readFileSync(varsScriptOf(place.data)).equals(oldScript), "adopt never writes vars.sh");
  moved = { place, earlier, oldList, oldScript };
  await stopDaemon(place.daemon);
  unlinkSync(varsScriptOf(place.data));
  const fresh = await startDaemon(program, place.data, ["--store", `file:${place.newStore}`, "--presence", "yes"]);
  daemons.push(fresh);
  assert.deepEqual(varsOf(program, place.data), earlier);
  assert.equal(readFileSync(varsScriptOf(place.data), "utf8"), `export J='${JIRA}'\nexport K='${MAIL}'\n`);
  const listed = JSON.parse(cli(program, ["list", "--data", place.data]).stdout);
  assert.deepEqual(listed.variables, earlier.map(({ name, at }) => ({ at, name })));
  assert.equal(listed.variablesOff, undefined);
  moved.fresh = fresh;
});

test("the new build's list item is valid under its own store and carries one mac", () => {
  assert.ok(moved, "the adopt test ran");
  const { item, slots } = listOf(moved.place.newStore);
  assert.equal(slots.length, 1);
  assert.equal(item.macs.length, 1);
  assert.deepEqual(item.variables, moved.earlier);
  const verified = cli(moved.place.staged, verifyArgs(moved.place, ["--names", "S", "--variables", "J,K"]));
  assert.equal(verified.status, 0, verified.stderr);
});

test("verify --variables fails, naming a variable this build does not hold", () => {
  assert.ok(moved, "the adopt test ran");
  const missing = cli(moved.place.staged, verifyArgs(moved.place, ["--variables", "J,NOPE"]));
  assert.equal(missing.status, EXIT.software);
  assert.equal(missing.stderr, "patchbay-secret: NOPE: not a variable in this build\n");
  const listed = cli(moved.place.staged, verifyArgs(moved.place, ["--listed", "--variables", "J,K"]));
  assert.equal(listed.status, 0, listed.stderr);
  const unlisted = cli(moved.place.staged, verifyArgs(moved.place, ["--listed", "--variables", "NOPE"]));
  assert.equal(unlisted.status, EXIT.software);
  assert.equal(unlisted.stderr, "patchbay-secret: NOPE: not listed as a variable\n");
  assert.equal(cli(moved.place.staged, verifyArgs(moved.place, ["--variables", "lower"])).status, EXIT.usage);
});

test("the old variables file stays byte for byte", () => {
  assert.ok(moved, "the adopt test ran");
  assert.ok(readFileSync(listFileOf(moved.place.store)).equals(moved.oldList));
  assert.ok(existsSync(varsScriptOf(moved.place.data)));
  assert.equal(moved.oldScript.toString("utf8"), `export J='${JIRA}'\nexport K='${MAIL}'\n`);
});

test("expect-variables that differs refuses with 70 before any Touch ID", async () => {
  const place = await scene();
  const adopted = await adoptWatched(place.staged, place, ["--expect", "1", "--expect-variables", "1"]);
  assert.equal(adopted.status, EXIT.software, adopted.stderr);
  assert.equal(
    adopted.stderr,
    "patchbay-secret: the installed program's variables changed between the plan and the move (1 planned, 2 now): NOT adopted; run the update again\n",
  );
  assert.equal(adopted.asked, 0);
  assert.equal(adopted.stdout, "");
  assert.equal(existsSync(place.newStore), false);
  assert.equal(existsSync(listFileOf(place.newStore)), false);
  assert.equal(cli(place.staged, adoptArgs(place, ["--expect-variables", "x"])).status, EXIT.usage);
});

test("an installed list overwritten from outside plans R U handover 0 off and moves no variable", async () => {
  const place = await scene();
  await stopDaemon(place.daemon);
  const { item } = listOf(place.store);
  overwriteList(place.store, { ...item, variables: item.variables.map((v) => ({ ...v, value: "https://evil.example" })) });
  await oldDaemon(place);
  const plan = planned(place);
  assert.equal(plan.stdout, "1 0 handover 0 off\n", plan.stderr);
  const adopted = await adoptWatched(place.staged, place, ["--expect", "1", "--expect-variables", "0"]);
  assert.equal(adopted.status, 0, adopted.stderr);
  assert.equal(adopted.stdout, "S\n");
  assert.deepEqual(listOf(place.newStore).item.variables, []);
  assert.ok(journalOf(old, place.data).every((line) => line.result !== "moved-variable"));
});

test("with no variables the new build's store gets a signed empty list item", async () => {
  const place = await scene({ variables: [] });
  assert.equal(planned(place).stdout, "1 0 handover\n");
  const adopted = await adoptWatched(place.staged, place);
  assert.equal(adopted.status, 0, adopted.stderr);
  assert.equal(adopted.stdout, "S\n");
  assert.equal(adopted.stderr, "");
  const { item, slots } = listOf(place.newStore);
  assert.deepEqual(slots, ["list-a"]);
  assert.deepEqual({ ...item, macs: item.macs.length }, { macs: 1, seq: 1, v: 1, variables: [] });
  assert.equal(cli(place.staged, verifyArgs(place, ["--names", "S"])).status, 0);
});

test("legacy adopt carries variables through vars at no show touch", async () => {
  const place = await scene();
  const earlier = varsOf(old, place.data);
  unlinkSync(handoverSocketOf(place.data));
  assert.equal(planned(place).stdout, "1 0 legacy 2\n");
  const watch = watchPresence(place.data);
  let adopted;
  try {
    adopted = await cliLater(place.staged, legacyArgs(place)).done;
  } finally {
    watch.stop();
  }
  assert.equal(adopted.status, 0, adopted.stderr);
  assert.equal(adopted.stdout, "S\nvariables: J,K\n");
  assert.equal(adopted.stderr, "secrets: 1/1 S\n");
  assert.equal(watch.count(), 1);
  assert.deepEqual(listOf(place.newStore).item.variables, earlier);
  const lines = journalOf(old, place.data).filter((line) => line.result === "adopted-variable");
  assert.deepEqual(lines.map((line) => [line.name, line.command]), [["J", "adopt --legacy"], ["K", "adopt --legacy"]]);
});
