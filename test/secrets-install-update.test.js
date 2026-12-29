import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { cdhashOf, listing, waitFor } from "./secrets-rig.mjs";
import { installedOf, listedOf, shapeOf, watchPresence } from "./secrets-adopt-rig.mjs";
import {
  NOT_UPDATED, OLDER, SCRIPT, VALUES, agentDaemon, agentLoads, binOf, changeSource, deadSocket, handoverSocket, hexOf, identity, install, installEnv,
  installLater, keptOf, lockHeld, lockOf, markerOf, oldDaemon, olderPrevious, previousOf, readableNames, root, scene, seeded, setUp, showValue,
  shown, snapshot, stampOf, standIn, stillAsBefore, tearDown,
} from "./secrets-install-rig.mjs";

const WARNING = fileURLToPath(new URL("../scripts/secrets-warning.sh", import.meta.url));
const INSTALL = fileURLToPath(new URL("../scripts/install.sh", import.meta.url));
const SLEEP_SECONDS = 30;
const PROMPT_LIMIT_MS = 15000;
const STALE_STORE = JSON.stringify({ STALE: { writer: "00".repeat(20), data: Buffer.from("x").toString("base64") } });

before(() => setUp("pbu-"));
after(() => tearDown());

test("an update with secrets hands them over and keeps the previous bundle, and nothing moves before adopt is done", async () => {
  const place = await seeded();
  await agentDaemon(place);
  const oldStore = readFileSync(place.store, "utf8");
  const stamp = readFileSync(stampOf(place.data), "utf8");
  olderPrevious(place);
  const seen = [];
  const watch = watchPresence(place.data, () => seen.push({
    build: cdhashOf(installedOf(place.data)), marker: existsSync(markerOf(place.data)), previous: existsSync(keptOf(place)),
  }));
  const result = await installLater(place, { PATCHBAY_SECRETS_TEST_PRESENCE: "wait" }).done;
  watch.stop();
  assert.equal(result.status, 0, shown(result));
  assert.deepEqual(seen, [{ build: place.oldBuild, marker: false, previous: false }]);
  assert.match(result.stdout, /moving 2 secrets to the new build asks for 2 Touch ID touches/);
  assert.match(result.stdout, /nothing is replaced until every touch is answered/);
  assert.doesNotMatch(result.stdout, /"Always" was not carried over/);
  assert.equal(spawnSync("codesign", ["--verify", "--strict", keptOf(place)]).status, 0);
  assert.equal(cdhashOf(join(keptOf(place), "Contents", "MacOS", "patchbay-secret")), place.oldBuild);
  const newBuild = cdhashOf(installedOf(place.data));
  assert.match(newBuild ?? "", /^[0-9a-f]{40}$/);
  assert.notEqual(newBuild, place.oldBuild);
  assert.deepEqual(agentLoads(place), [place.oldBuild, newBuild]);
  assert.deepEqual(listing(binOf(place.data)).sort(), ["Patchbay.app", "previous"]);
  assert.deepEqual(listing(previousOf(place.data)), [hexOf(place)]);
  assert.notEqual(readFileSync(stampOf(place.data), "utf8"), stamp);
  assert.equal(readFileSync(place.store, "utf8"), oldStore);
  const items = shapeOf(listedOf(installedOf(place.data), place.data));
  assert.deepEqual(items.map((item) => [item.name, item.unreadable]), [["KEY", false], ["TOKEN", false]]);
  assert.equal(items.find((item) => item.name === "KEY").grants.length, 1);
  assert.deepEqual(items.find((item) => item.name === "TOKEN").projects, ["alpha", "beta"]);
  assert.equal(showValue(place, "TOKEN").stdout, `${VALUES.token}\n`);
});

test("a cancelled adopt leaves everything as it was", async () => {
  const place = await seeded();
  const old = await oldDaemon(place);
  const pid = old.child.pid;
  const earlier = snapshot(place);
  const oldStore = readFileSync(place.store, "utf8");
  const result = install(place, { PATCHBAY_SECRETS_TEST_PRESENCE: "no" });
  assert.equal(result.status, 3, shown(result));
  assert.match(result.stdout, /secrets: NOT updated \(adopt exit 77\); the installed program keeps all its secrets/);
  assert.doesNotMatch(result.stdout, /planted|Always|«Всегда»/);
  stillAsBefore(place, earlier);
  assert.ok(!existsSync(place.newStore));
  assert.equal(readFileSync(place.store, "utf8"), oldStore);
  assert.equal(old.child.pid, pid);
  assert.equal(old.child.exitCode, null);
  assert.deepEqual(readableNames(place), ["KEY", "TOKEN"]);
});

test("without a terminal or with PATCHBAY_SECRETS_NO_ADOPT=1 secrets refuse the update, and with none it updates keeping the previous bundle", async () => {
  const place = await seeded();
  await oldDaemon(place);
  const earlier = snapshot(place);
  for (const extra of [{ PATCHBAY_SECRETS_TEST_STORE: null }, { PATCHBAY_SECRETS_NO_ADOPT: "1" }]) {
    const refused = install(place, extra);
    assert.equal(refused.status, 3, shown(refused));
    assert.match(refused.stdout, /secrets: NOT updated: 2 secrets need your Touch ID to move; run scripts\/secrets-install.sh in a terminal/);
    assert.doesNotMatch(refused.stdout, /Touch ID touches/);
    stillAsBefore(place, earlier);
    assert.deepEqual(readableNames(place), ["KEY", "TOKEN"]);
  }
  const empty = await scene();
  writeFileSync(empty.store, "{}");
  await oldDaemon(empty);
  const updated = install(empty, { PATCHBAY_SECRETS_NO_ADOPT: "1" });
  assert.equal(updated.status, 0, shown(updated));
  assert.doesNotMatch(updated.stdout, /unreadable|Touch ID/);
  assert.notEqual(cdhashOf(installedOf(empty.data)), empty.oldBuild);
  assert.equal(cdhashOf(join(keptOf(empty), "Contents", "MacOS", "patchbay-secret")), empty.oldBuild);
});

test("an old issuer that does not answer refuses the update", async () => {
  const place = await seeded();
  const earlier = snapshot(place);
  const result = install(place);
  assert.equal(result.status, 3, shown(result));
  assert.match(result.stdout, /secrets: NOT updated: the installed issuer did not answer/);
  stillAsBefore(place, earlier);
});

test("an installed program that reports only unreadable secrets stays in place, unless the owner accepts them; then it is kept as their only reader and later updates never prune it", async () => {
  const place = await scene();
  writeFileSync(place.store, STALE_STORE);
  await oldDaemon(place);
  const earlier = snapshot(place);
  const refused = install(place);
  assert.equal(refused.status, 3, shown(refused));
  assert.match(refused.stdout, /secrets: NOT updated: the installed program reports 1 secret it cannot read right now; this may be temporary/);
  assert.match(refused.stdout, /PATCHBAY_SECRETS_ACCEPT_UNREADABLE=1/);
  assert.ok(refused.stdout.includes(`kept at ${keptOf(place)} as the only one that can read them, and it is not removed automatically`));
  stillAsBefore(place, earlier);
  const accepted = install(place, { PATCHBAY_SECRETS_ACCEPT_UNREADABLE: "1" });
  assert.equal(accepted.status, 0, shown(accepted));
  assert.match(accepted.stdout, /now show as unreadable/);
  assert.doesNotMatch(accepted.stdout, /Touch ID/);
  assert.ok(accepted.stdout.includes(`the previous program is kept at ${keptOf(place)} and is the only one that can read those 1 secret; it is not removed automatically`));
  assert.equal(cdhashOf(join(keptOf(place), "Contents", "MacOS", "patchbay-secret")), place.oldBuild);
  assert.ok(existsSync(join(previousOf(place.data), hexOf(place), "unadopted")));
  assert.ok(!existsSync(markerOf(place.data)));
  const between = cdhashOf(installedOf(place.data)).slice(0, 16);
  olderPrevious(place);
  changeSource();
  const later = install(place, { PATCHBAY_SECRETS_PREBUILT: standIn(place, "nothing-held", { plan: 'print "0 0 handover"' }) });
  assert.equal(later.status, 0, shown(later));
  assert.deepEqual(listing(previousOf(place.data)).sort(), [hexOf(place), between].sort());
  assert.ok(existsSync(join(previousOf(place.data), hexOf(place), "unadopted")));
  assert.ok(!existsSync(join(previousOf(place.data), between, "unadopted")));
});

test("a verify that fails at the final path rolls back, keeps older previous bundles, and adopt ran before anything moved", async () => {
  const place = await scene();
  const state = join(place.dir, "adopt-state");
  const failing = standIn(place, "verify-fails", { state });
  const earlier = snapshot(place);
  const older = olderPrevious(place);
  const result = install(place, { PATCHBAY_SECRETS_PREBUILT: failing });
  assert.equal(result.status, 3, shown(result));
  assert.equal(readFileSync(state, "utf8"), `${place.oldBuild} none none\n`);
  assert.match(result.stdout, /secrets: NOT updated: the new build could not read the moved secrets at its final place; the previous program is back/);
  stillAsBefore(place, earlier, { previous: [OLDER] });
  assert.equal(readFileSync(join(older, "marker"), "utf8"), "older");
});

test("kept records are checked at the final path, and kept records with names this build does not accept are named as unchecked in plain words", async () => {
  const place = await scene();
  const calls = join(place.dir, "verify-calls");
  const keeping = standIn(place, "keeps", {
    adopt: "print A; print 'kept: OLD,OTHER (+1 unnamed)'", verify: `print -r -- "$*" >> '${calls}'; exit 0`,
  });
  const result = install(place, { PATCHBAY_SECRETS_PREBUILT: keeping });
  assert.equal(result.status, 0, shown(result));
  const checked = readFileSync(calls, "utf8").trim().split("\n");
  assert.equal(checked.length, 1);
  assert.match(checked[0], /^adopt --verify --names A,OLD,OTHER --data /);
  assert.match(result.stdout, /secrets: the new build already held these and keeps them: OLD,OTHER, plus 1 with names this build does not accept\n/);
  assert.match(result.stdout, /secrets: 1 kept record with a name this build does not accept cannot be checked\n/);
  assert.doesNotMatch(result.stdout, /unnamed/);
  assert.ok(existsSync(keptOf(place)));
  assert.ok(!existsSync(markerOf(place.data)));
});

test("adopted and kept names are checked together", async () => {
  const place = await scene();
  const calls = join(place.dir, "verify-calls");
  const both = standIn(place, "both", { plan: 'print "2 0 handover"', adopt: "print A,B; print 'kept: C'", verify: `print -r -- "$*" >> '${calls}'; exit 0` });
  const result = install(place, { PATCHBAY_SECRETS_PREBUILT: both });
  assert.equal(result.status, 0, shown(result));
  assert.match(readFileSync(calls, "utf8"), /^adopt --verify --names A,B,C --data /);
});

test("a failing plan, adopt or move prints NOT updated and exits 3", async () => {
  const cases = [
    { name: "plan-fails", script: { plan: "exit 70" }, said: /could not say what it holds \(adopt --plan exit 70\)/ },
    { name: "adopt-fails", script: { adopt: "exit 70" }, said: /\(adopt exit 70\); the installed program keeps all its secrets/ },
    { name: "move-fails", script: { verify: "exit 0" }, blocked: true, said: /the bundles could not be swapped; the previous program is back/ },
  ];
  for (const each of cases) {
    const place = await scene();
    const failing = standIn(place, each.name, each.script);
    if (each.blocked) writeFileSync(previousOf(place.data), "in the way");
    const earlier = snapshot(place);
    const result = install(place, { PATCHBAY_SECRETS_PREBUILT: failing });
    assert.equal(result.status, 3, `${each.name}: ${shown(result)}`);
    assert.match(result.stdout, NOT_UPDATED, each.name);
    assert.match(result.stdout, each.said, each.name);
    assert.deepEqual(identity(installedOf(place.data)), earlier.installed, each.name);
    assert.equal(readFileSync(stampOf(place.data), "utf8"), earlier.stamp, each.name);
    assert.ok(!existsSync(join(binOf(place.data), "new")), each.name);
    assert.ok(!existsSync(markerOf(place.data)), each.name);
  }
});

test("an adopt that moves fewer names than the plan counted refuses the update, and adopt is told the planned count", async () => {
  const place = await scene();
  const calls = join(place.dir, "adopt-calls");
  const fewer = standIn(place, "fewer", { plan: 'print "2 0 handover"', adopt: `print -r -- "$*" >> '${calls}'; print A` });
  const earlier = snapshot(place);
  const result = install(place, { PATCHBAY_SECRETS_PREBUILT: fewer });
  assert.equal(result.status, 3, shown(result));
  assert.match(result.stdout, /secrets: NOT updated: the installed program's readable secrets changed between the plan and the move \(2 planned, 1 moved\); run scripts\/secrets-install.sh again/);
  assert.match(readFileSync(calls, "utf8"), /^adopt --from .* --expect 2( |$)/m);
  stillAsBefore(place, earlier);
});

test("a TERM while adopt waits ends adopt too, so no Touch ID window is left behind", async () => {
  const place = await scene();
  const pidFile = join(place.dir, "adopt-pid");
  const waiting = standIn(place, "waiting", { adopt: `print $$ > '${pidFile}'; exec sleep ${SLEEP_SECONDS}` });
  const earlier = snapshot(place);
  const run = installLater(place, { PATCHBAY_SECRETS_PREBUILT: waiting });
  await waitFor(() => existsSync(pidFile) && readFileSync(pidFile, "utf8").trim() !== "", "the stand-in's adopt");
  const pid = Number(readFileSync(pidFile, "utf8").trim());
  run.child.kill("SIGTERM");
  const end = await run.done;
  assert.notEqual(end.status, 0, shown(end));
  assert.match(end.stdout, /secrets: NOT updated: interrupted; the installed program keeps all its secrets/);
  await waitFor(() => { try { process.kill(pid, 0); return false; } catch { return true; } }, "adopt to end");
  stillAsBefore(place, earlier);
});

test("a second run while another holds the lock changes nothing, for install and for remove", async () => {
  const place = await scene();
  const earlier = snapshot(place);
  const held = await lockHeld(place);
  try {
    for (const args of [[], ["remove"]]) {
      const result = install(place, { PATCHBAY_SECRETS_PREBUILT: standIn(place, `locked${args.length}`) }, args);
      assert.equal(result.status, 3, shown(result));
      assert.match(result.stdout, /secrets: another secrets install is running; nothing was changed/);
      stillAsBefore(place, earlier);
    }
  } finally {
    await held.release();
  }
  assert.ok(existsSync(lockOf(place.data)));
});

test("a TERM during the swap is undone at once", async () => {
  const place = await scene();
  const ready = join(place.dir, "verify-started");
  const slow = standIn(place, "slow", { verify: `touch '${ready}'; sleep ${SLEEP_SECONDS}; exit 0` });
  const earlier = snapshot(place);
  const started = Date.now();
  const child = spawn("zsh", [SCRIPT], { env: installEnv(place, { PATCHBAY_SECRETS_PREBUILT: slow }), stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "";
  child.stdout.on("data", (chunk) => { stdout += chunk; });
  child.stderr.on("data", (chunk) => { stdout += chunk; });
  const exited = new Promise((resolve) => child.once("exit", (status, signal) => resolve({ status, signal })));
  await waitFor(() => existsSync(ready), "the stand-in's verify");
  assert.ok(existsSync(markerOf(place.data)));
  child.kill("SIGTERM");
  const end = await exited;
  assert.ok(Date.now() - started < PROMPT_LIMIT_MS, `took ${Date.now() - started} ms`);
  assert.notEqual(end.status, 0, stdout);
  assert.match(stdout, /secrets: NOT updated: interrupted; the previous program is back/);
  assert.deepEqual(identity(installedOf(place.data)), earlier.installed);
  assert.equal(readFileSync(stampOf(place.data), "utf8"), earlier.stamp);
  assert.ok(!existsSync(markerOf(place.data)));
  assert.ok(!existsSync(join(binOf(place.data), "new")));
});

test("the test switches are refused for the real data folder", () => {
  const dir = join(root(), "real");
  const home = join(dir, "home");
  const fakeBin = join(dir, "bin");
  const called = join(dir, "launchctl-called");
  mkdirSync(home, { recursive: true });
  mkdirSync(fakeBin, { recursive: true });
  writeFileSync(join(fakeBin, "launchctl"), `#!/bin/sh\necho "$@" >> '${called}'\n`, { mode: 0o755 });
  const switches = [
    { PATCHBAY_SECRETS_TEST_STORE: join(dir, "s.json") }, { PATCHBAY_SECRETS_TEST_PRESENCE: "yes" },
    { PATCHBAY_SECRETS_TEST_AGENT: join(dir, "agent") },
  ];
  for (const extra of switches) {
    const env = installEnv({ dir, data: null, newStore: null }, { PATCHBAY_SECRETS_TEST_PRESENCE: null, PATH: `${fakeBin}:/usr/bin:/bin:/usr/sbin:/sbin`, ...extra });
    const result = spawnSync("zsh", [SCRIPT], { env, encoding: "utf8" });
    assert.equal(result.status, 1, shown(result));
    assert.match(result.stderr, /work only with PATCHBAY_SECRETS_DATA set to a test folder/);
  }
  assert.deepEqual(listing(home), []);
  assert.ok(!existsSync(called));
});

test("the legacy path from a build without handover.sock, also when a dead handover.sock is left behind, and the owner is told «Always» was not carried", async () => {
  const place = await seeded();
  await agentDaemon(place);
  unlinkSync(handoverSocket(place));
  deadSocket(handoverSocket(place));
  const result = install(place);
  assert.equal(result.status, 0, shown(result));
  assert.match(result.stdout, /moving 2 secrets to the new build asks for 3 Touch ID touches: one to accept them, then one for each secret/);
  assert.match(result.stdout, /"Always" was not carried over from this build; each command that had it asks once more on its first run/);
  assert.match(result.stderr, /^secrets: [12]\/2 KEY$/m);
  assert.match(result.stderr, /^secrets: [12]\/2 TOKEN$/m);
  const items = shapeOf(listedOf(installedOf(place.data), place.data));
  assert.deepEqual(items, [
    { name: "KEY", projects: [], grants: [], unreadable: false },
    { name: "TOKEN", projects: ["alpha", "beta"], grants: [], unreadable: false },
  ]);
  assert.equal(showValue(place, "KEY").stdout, `${VALUES.key}\n`);
  assert.equal(showValue(place, "TOKEN").stdout, `${VALUES.token}\n`);
});

function warningFor(status) {
  return spawnSync("zsh", ["-c", `source '${WARNING}'; secrets_warning ${status}`], { encoding: "utf8" });
}

test("install.sh's warning says what happened to the secrets program, and is repeated as its last line", () => {
  assert.equal(warningFor(0).stderr, "");
  assert.match(warningFor(3).stderr, /^WARNING: the secrets program was NOT updated \(see above\): the installed one keeps all its secrets; the rest is installed\.\n$/);
  assert.match(warningFor(4).stderr, /^WARNING: the secrets program is in place but launchd did not start it \(see above\); nothing is lost; run scripts\/secrets-install.sh again\.\n$/);
  assert.match(warningFor(5).stderr, /^WARNING: the secrets program update is HALF DONE \(see above\); nothing is lost, but run scripts\/secrets-install.sh again now\.\n$/);
  assert.match(warningFor(1).stderr, /^WARNING: the secrets issuer was not installed or updated \(see above\); the rest is installed\.\n$/);
  for (const status of [0, 1, 3, 4, 5]) assert.equal(warningFor(status).status, 0);
  const lines = readFileSync(INSTALL, "utf8").trimEnd().split("\n");
  assert.equal(lines.at(-1), 'secrets_warning "$secrets_status"');
  assert.equal(lines.filter((line) => line.includes('secrets_warning "$secrets_status"')).length, 2);
  assert.ok(lines.includes('  "$repo/scripts/secrets-install.sh" || secrets_status=$?'));
});
