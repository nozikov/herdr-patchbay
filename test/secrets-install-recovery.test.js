import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { cdhashOf, listing, socketOf } from "./secrets-rig.mjs";
import { installedOf } from "./secrets-adopt-rig.mjs";
import {
  OLDER, agentDaemon, agentLoads, agentMode, binOf, bundleOf, lockOf, oldDaemon, unsignedOver, deadSocket, handoverSocket, hexOf, identity, install, keptOf, markerOf,
  previousOf, readableNames, scene, second, seeded, setUp, shown, snapshot, stampOf, standIn, stillAsBefore, tearDown, unverifiedOf,
} from "./secrets-install-rig.mjs";

const ABSENT = { PATCHBAY_SECRETS_PREBUILT: "/nonexistent/patchbay-secret" };

before(() => setUp("pbr-"));
after(() => tearDown());

function interruptedLayout(place, binary = second()) {
  mkdirSync(join(previousOf(place.data), hexOf(place)), { recursive: true });
  cpSync(bundleOf(place.data), keptOf(place), { recursive: true });
  cpSync(binary, installedOf(place.data));
  assert.equal(spawnSync("codesign", ["-s", "-", "-o", "runtime", "--force", bundleOf(place.data)]).status, 0);
  const unverified = cdhashOf(installedOf(place.data));
  assert.notEqual(unverified, place.oldBuild);
  writeFileSync(markerOf(place.data), `${hexOf(place)}\n`);
  return { kept: identity(join(keptOf(place), "Contents", "MacOS", "patchbay-secret")), unverified };
}

function listeningAt(path) {
  return new Promise((resolve) => {
    const server = net.createServer((socket) => socket.end());
    server.listen(path, () => resolve(server));
  });
}

test("an interrupted update is undone on the next run: the unverified bundle is set aside, a dead socket goes, a live one stays", async () => {
  const place = await scene();
  const stamp = readFileSync(stampOf(place.data), "utf8");
  const layout = interruptedLayout(place);
  deadSocket(handoverSocket(place));
  const live = await listeningAt(socketOf(place.data));
  let result;
  let liveKept;
  try {
    result = install(place, ABSENT);
    liveKept = existsSync(socketOf(place.data));
  } finally {
    await new Promise((resolve) => live.close(resolve));
  }
  assert.ok(liveKept, "a socket something listens on is never removed");
  assert.equal(result.status, 1, shown(result));
  assert.match(result.stdout, /secrets: an unfinished update was undone; the previous program is back/);
  assert.equal(cdhashOf(installedOf(place.data)), place.oldBuild);
  assert.deepEqual(identity(installedOf(place.data)), layout.kept);
  const aside = join(unverifiedOf(place.data), layout.unverified.slice(0, 16), "Patchbay.app");
  assert.equal(cdhashOf(join(aside, "Contents", "MacOS", "patchbay-secret")), layout.unverified);
  assert.ok(!existsSync(markerOf(place.data)));
  assert.deepEqual(listing(previousOf(place.data)), []);
  assert.ok(!existsSync(handoverSocket(place)));
  assert.equal(readFileSync(stampOf(place.data), "utf8"), stamp);
});

test("a crash after the marker but before the first move only clears the marker", async () => {
  const place = await scene();
  const earlier = snapshot(place);
  writeFileSync(markerOf(place.data), `${hexOf(place)}\n`);
  writeFileSync(`${markerOf(place.data)}.tmp`, "stray");
  const result = install(place, ABSENT);
  assert.equal(result.status, 1, shown(result));
  assert.match(result.stdout, /an unfinished update was undone/);
  assert.deepEqual(identity(installedOf(place.data)), earlier.installed);
  assert.ok(!existsSync(markerOf(place.data)));
  assert.ok(!existsSync(`${markerOf(place.data)}.tmp`));
});

test("a garbled marker beside a runnable installed program is removed and the run goes on; with the bundle missing it restores the one previous bundle, and with none it stops half done", async () => {
  const place = await scene();
  const earlier = snapshot(place);
  const garbled = "not a build";
  writeFileSync(markerOf(place.data), garbled);
  const dropped = install(place, ABSENT);
  assert.equal(dropped.status, 1, shown(dropped));
  assert.match(dropped.stdout, /secrets: an unreadable update marker was removed; the installed program stays as it is/);
  assert.match(dropped.stderr, /the build or its signature failed/);
  assert.ok(!existsSync(markerOf(place.data)));
  assert.deepEqual(identity(installedOf(place.data)), earlier.installed);
  const aside = join(place.dir, "aside");
  cpSync(bundleOf(place.data), aside, { recursive: true });
  rmSync(bundleOf(place.data), { recursive: true, force: true });
  writeFileSync(markerOf(place.data), garbled);
  const stopped = install(place, ABSENT);
  assert.equal(stopped.status, 5, shown(stopped));
  assert.match(stopped.stdout, /secrets: the update is half done: the previous program could not be put back by itself/);
  assert.equal(readFileSync(markerOf(place.data), "utf8"), garbled);
  mkdirSync(join(previousOf(place.data), hexOf(place)), { recursive: true });
  cpSync(aside, keptOf(place), { recursive: true });
  writeFileSync(join(previousOf(place.data), hexOf(place), "unadopted"), "");
  const restored = install(place, ABSENT);
  assert.equal(restored.status, 1, shown(restored));
  assert.match(restored.stdout, /an unfinished update was undone/);
  assert.deepEqual(identity(installedOf(place.data)).bytes, earlier.installed.bytes);
  assert.ok(!existsSync(markerOf(place.data)));
  assert.ok(!existsSync(previousOf(place.data)), "the restored entry goes with its unadopted file");
});

test("remove refuses while any program can still read secrets, says what would become unreadable, and goes ahead only when told to", async () => {
  const place = await seeded();
  const silent = install(place, {}, ["remove"]);
  assert.equal(silent.status, 3, shown(silent));
  assert.match(silent.stdout, /secrets: NOT removed: the installed issuer did not answer, so it cannot say whether it holds secrets/);
  await oldDaemon(place);
  const holding = install(place, {}, ["remove"]);
  assert.equal(holding.status, 3, shown(holding));
  assert.match(holding.stdout, /secrets: NOT removed: the installed program holds secrets; removing it makes them unreadable for good/);
  assert.match(holding.stdout, /PATCHBAY_SECRETS_REMOVE_ANYWAY=1/);
  assert.ok(existsSync(installedOf(place.data)));
  const empty = await scene();
  writeFileSync(empty.store, "{}");
  await oldDaemon(empty);
  mkdirSync(join(previousOf(empty.data), OLDER), { recursive: true });
  writeFileSync(join(previousOf(empty.data), OLDER, "unadopted"), "");
  const kept = install(empty, {}, ["remove"]);
  assert.equal(kept.status, 3, shown(kept));
  assert.match(kept.stdout, /secrets: NOT removed: .*previous.* is the only program that can read secrets it stored/);
  assert.ok(existsSync(join(previousOf(empty.data), OLDER, "unadopted")));
  writeFileSync(`${markerOf(empty.data)}.tmp`, "stray");
  const anyway = install(empty, { PATCHBAY_SECRETS_REMOVE_ANYWAY: "1" }, ["remove"]);
  assert.equal(anyway.status, 0, shown(anyway));
  assert.ok(!existsSync(binOf(empty.data)));
  assert.ok(!existsSync(`${markerOf(empty.data)}.tmp`));
  assert.ok(existsSync(lockOf(empty.data)));
});

test("remove refuses during an unfinished update", async () => {
  const place = await scene();
  writeFileSync(markerOf(place.data), `${hexOf(place)}\n`);
  const result = install(place, {}, ["remove"]);
  assert.equal(result.status, 1, shown(result));
  assert.match(result.stderr, /finish or undo the update first: run scripts\/secrets-install.sh/);
  assert.ok(existsSync(installedOf(place.data)));
  assert.ok(existsSync(markerOf(place.data)));
});

async function agentScene(mode) {
  const place = await seeded();
  await agentDaemon(place);
  const earlier = snapshot(place);
  agentMode(place, mode);
  return { place, earlier, result: install(place) };
}

test("a new issuer that does not list the moved names rolls back and starts the old one again", async () => {
  const { place, earlier, result } = await agentScene("empty");
  assert.equal(result.status, 3, shown(result));
  assert.match(result.stdout, /secrets: NOT updated: the new issuer does not list every moved secret as readable; the previous program is back/);
  stillAsBefore(place, earlier);
  const loads = agentLoads(place);
  assert.equal(loads.length, 3);
  assert.equal(loads[0], place.oldBuild);
  assert.notEqual(loads[1], place.oldBuild);
  assert.equal(loads[2], place.oldBuild);
  assert.deepEqual(readableNames(place), ["KEY", "TOKEN"]);
  assert.equal(listing(unverifiedOf(place.data)).length, 1);
});

test("a new issuer that launchd cannot start rolls back", async () => {
  const { place, earlier, result } = await agentScene("refuse-new");
  assert.equal(result.status, 3, shown(result));
  assert.match(result.stdout, /secrets: NOT updated: the new issuer could not be started; the previous program is back/);
  stillAsBefore(place, earlier);
  assert.deepEqual(readableNames(place), ["KEY", "TOKEN"]);
});

test("when the rollback cannot start the old issuer either, the old program is back and the exit is 4", async () => {
  const { place, earlier, result } = await agentScene("refuse");
  assert.equal(result.status, 4, shown(result));
  assert.match(result.stdout, /secrets: NOT updated: the previous program is back, but launchd did not start it; run scripts\/secrets-install.sh again/);
  stillAsBefore(place, earlier);
});

test("an undo that cannot put the previous bundle back exits 5, keeps the marker, and the next run finishes it", async () => {
  const place = await scene();
  const earlier = snapshot(place);
  const stuck = standIn(place, "stuck", { verify: `chmod 500 '${binOf(place.data)}'; exit 70` });
  let result;
  try {
    result = install(place, { PATCHBAY_SECRETS_PREBUILT: stuck });
  } finally {
    chmodSync(binOf(place.data), 0o700);
  }
  assert.equal(result.status, 5, shown(result));
  assert.match(result.stdout, /secrets: the update is half done: the previous program could not be put back by itself/);
  assert.ok(existsSync(markerOf(place.data)));
  const again = install(place, ABSENT);
  assert.equal(again.status, 1, shown(again));
  assert.match(again.stdout, /an unfinished update was undone/);
  assert.deepEqual(identity(installedOf(place.data)), earlier.installed);
  assert.ok(!existsSync(markerOf(place.data)));
});

test("an installed bundle without a runnable program is not taken for no program: nothing is updated or moved", async () => {
  const place = await scene();
  rmSync(installedOf(place.data));
  const result = install(place);
  assert.equal(result.status, 3, shown(result));
  assert.match(result.stdout, /secrets: NOT updated: the installed bundle .* has no runnable program, so it stays in place as it is/);
  assert.ok(existsSync(bundleOf(place.data)));
  assert.ok(!existsSync(installedOf(place.data)));
  assert.ok(!existsSync(previousOf(place.data)));
  assert.ok(!existsSync(join(binOf(place.data), "new")));
});

test("two unverified bundles without a readable signature are both kept aside, under different names", async () => {
  const place = await scene();
  for (const round of [1, 2]) {
    interruptedLayout(place);
    unsignedOver(installedOf(place.data));
    const result = install(place, ABSENT);
    assert.equal(result.status, 1, `${round}: ${shown(result)}`);
  }
  const aside = listing(unverifiedOf(place.data));
  assert.equal(aside.length, 2, aside.join(","));
  for (const name of aside) assert.match(name, /^unknown-/);
  assert.equal(cdhashOf(installedOf(place.data)), place.oldBuild);
});

test("two different unverified bundles set aside by two recoveries both stay", async () => {
  const place = await scene();
  const first = interruptedLayout(place);
  assert.equal(install(place, ABSENT).status, 1);
  const script = join(place.dir, "third");
  writeFileSync(script, "#!/bin/zsh\nexit 0\n", { mode: 0o755 });
  const next = interruptedLayout(place, script);
  assert.notEqual(next.unverified, first.unverified);
  const result = install(place, ABSENT);
  assert.equal(result.status, 1, shown(result));
  assert.deepEqual(listing(unverifiedOf(place.data)).sort(), [first.unverified.slice(0, 16), next.unverified.slice(0, 16)].sort());
  assert.equal(cdhashOf(installedOf(place.data)), place.oldBuild);
});

async function startedMarker() {
  const place = await seeded();
  await agentDaemon(place);
  const oldStamp = readFileSync(stampOf(place.data), "utf8");
  const updated = install(place);
  assert.equal(updated.status, 0, shown(updated));
  const stamp = readFileSync(stampOf(place.data), "utf8");
  const newBuild = cdhashOf(installedOf(place.data));
  writeFileSync(markerOf(place.data), `started ${hexOf(place)} ${newBuild.slice(0, 16)}\n${stamp.trim()}\nKEY,TOKEN\n`);
  writeFileSync(stampOf(place.data), oldStamp);
  return { place, stamp, oldStamp, newBuild };
}

test("a marker of a started update over a healthy new build is finished forward, never rolled back", async () => {
  const { place, stamp, newBuild } = await startedMarker();
  const loads = agentLoads(place).length;
  const result = install(place, ABSENT);
  assert.equal(result.status, 0, shown(result));
  assert.match(result.stdout, /secrets: an interrupted update was completed: .* is the new build; the previous program is kept at /);
  assert.match(result.stdout, /secrets: up to date/);
  assert.ok(!existsSync(markerOf(place.data)));
  assert.equal(readFileSync(stampOf(place.data), "utf8"), stamp);
  assert.equal(cdhashOf(installedOf(place.data)), newBuild);
  assert.equal(cdhashOf(join(keptOf(place), "Contents", "MacOS", "patchbay-secret")), place.oldBuild);
  assert.ok(!existsSync(unverifiedOf(place.data)));
  assert.equal(agentLoads(place).length, loads);
  assert.deepEqual(readableNames(place), ["KEY", "TOKEN"]);
});

test("a marker of a started update whose new issuer fails the check leaves both builds in place and exits 5", async () => {
  const { place, oldStamp, newBuild } = await startedMarker();
  spawnSync(place.agent, ["stop"]);
  agentMode(place, "empty");
  const marker = readFileSync(markerOf(place.data), "utf8");
  const result = install(place, ABSENT);
  assert.equal(result.status, 5, shown(result));
  assert.match(result.stdout, /secrets: an interrupted update could not be confirmed: the new build \([0-9a-f]{16}\) stays installed at .* and the previous build \([0-9a-f]{16}\) stays at .*; nothing was removed/);
  assert.equal(readFileSync(markerOf(place.data), "utf8"), marker);
  assert.equal(cdhashOf(installedOf(place.data)), newBuild);
  assert.ok(existsSync(keptOf(place)));
  assert.ok(!existsSync(unverifiedOf(place.data)));
  assert.equal(readFileSync(stampOf(place.data), "utf8"), oldStamp);
});
