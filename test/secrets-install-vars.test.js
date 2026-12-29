import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cdhashOf, cli, listOf, varsScriptOf } from "./secrets-rig.mjs";
import { installedOf, seedVariables } from "./secrets-adopt-rig.mjs";
import {
  agentDaemon, hexOf, install, keptOf, markerOf, oldDaemon, scene, setUp, shown, snapshot, stampOf, standIn, stillAsBefore, tearDown,
} from "./secrets-install-rig.mjs";

const ABSENT = { PATCHBAY_SECRETS_PREBUILT: "/nonexistent/patchbay-secret" };
const SECRETS = [["S", "s3cr3t-SENTINEL-install-vars"]];
const VARIABLES = [["J", "https://jira.example"], ["K", "smtp.example"]];
const OFF_LINE = "secrets: the installed program's variables are switched off (changed from outside); none are moved, add them again after the update\n";
const OFF_REFUSED = "secrets: NOT updated: the installed program's variables are switched off (changed from outside); enter the secrets again or add the variables again first, or, to update without them, run again with PATCHBAY_SECRETS_DROP_VARIABLES=1\n";
const REMOVED_LINE = "secrets: the program is removed; the secrets and variables stay in the login keychain (search patchbay-secret and patchbay-var in Keychain Access)";

before(() => setUp("pbv-"));
after(() => tearDown());

async function withVariables() {
  const place = await scene();
  await seedVariables(installedOf(place.data), place, SECRETS, VARIABLES);
  return place;
}

const callsOf = (path) => (existsSync(path) ? readFileSync(path, "utf8").trim().split("\n") : []);
const recorder = (path, then = "exit 0") => `print -r -- "$*" >> '${path}'; ${then}`;

test("an update with secrets and variables says both counts and verifies the variables at the final path", async () => {
  const place = await withVariables();
  await agentDaemon(place);
  const result = install(place);
  assert.equal(result.status, 0, shown(result));
  assert.match(result.stdout, /secrets: moving 1 secret and 2 variables to the new build asks for 2 Touch ID touches: one from the installed program, one from the new build\./);
  assert.notEqual(cdhashOf(installedOf(place.data)), place.oldBuild);
  assert.deepEqual(listOf(place.newStore).item.variables.map((v) => v.name), ["J", "K"]);
  const listed = JSON.parse(cli(installedOf(place.data), ["vars", "--data", place.data]).stdout);
  assert.deepEqual(listed.variables.map((v) => [v.name, v.value]), VARIABLES);

  const other = await scene();
  const calls = join(other.dir, "verify-calls");
  const both = standIn(other, "vars-both", { plan: 'print "1 0 handover 2"', adopt: "print A; print 'variables: J,K'", verify: recorder(calls) });
  const checked = install(other, { PATCHBAY_SECRETS_PREBUILT: both });
  assert.equal(checked.status, 0, shown(checked));
  const [secretsChecked, variablesChecked] = callsOf(calls);
  assert.match(secretsChecked, /^adopt --verify --names A --data /);
  assert.match(variablesChecked, /^adopt --verify --variables J,K --data /);

  const third = await scene();
  const failing = standIn(third, "vars-unread", {
    plan: 'print "1 0 handover 2"', adopt: "print A; print 'variables: J,K'", verify: 'case " $* " in *" --variables "*) exit 70 ;; *) exit 0 ;; esac',
  });
  const unread = install(third, { PATCHBAY_SECRETS_PREBUILT: failing });
  assert.equal(unread.status, 3, shown(unread));
  assert.match(unread.stdout, /secrets: NOT updated: the new build could not read the moved variables at its final place; the previous program is back/);
});

test("a plan with variables and no readable secret refuses with exit 3 before any touch", async () => {
  const place = await scene();
  const calls = join(place.dir, "adopt-calls");
  const earlier = snapshot(place);
  const lonely = standIn(place, "vars-lonely", { plan: 'print "0 0 handover 2"', adopt: recorder(calls, "print") });
  const result = install(place, { PATCHBAY_SECRETS_PREBUILT: lonely });
  assert.equal(result.status, 3, shown(result));
  assert.match(result.stdout, /secrets: NOT updated: the installed program lists variables without a readable secret\n/);
  assert.doesNotMatch(result.stdout, /Touch ID/);
  assert.deepEqual(callsOf(calls), []);
  stillAsBefore(place, earlier);
});

test("PATCHBAY_SECRETS_NO_ADOPT=1 with variables refuses with exit 3", async () => {
  const place = await scene();
  const earlier = snapshot(place);
  const held = standIn(place, "vars-held", { plan: 'print "1 0 handover 2"' });
  const result = install(place, { PATCHBAY_SECRETS_PREBUILT: held, PATCHBAY_SECRETS_NO_ADOPT: "1" });
  assert.equal(result.status, 3, shown(result));
  assert.match(result.stdout, /secrets: NOT updated: 1 secret and 2 variables need your Touch ID to move; run scripts\/secrets-install.sh in a terminal\n/);
  stillAsBefore(place, earlier);
});

test("a stand-in whose plan has three words updates as before", async () => {
  const place = await scene();
  const calls = join(place.dir, "calls");
  const three = standIn(place, "vars-three", { adopt: `print -r -- "$*" >> '${calls}'; print A`, verify: recorder(calls) });
  const result = install(place, { PATCHBAY_SECRETS_PREBUILT: three });
  assert.equal(result.status, 0, shown(result));
  assert.match(result.stdout, /secrets: moving 1 secret to the new build asks for 2 Touch ID touches/);
  assert.doesNotMatch(result.stdout, /variable/);
  const [adopted, verified] = callsOf(calls);
  assert.match(adopted, /^adopt --from .* --expect 1 --expect-variables 0 /);
  assert.match(verified, /^adopt --verify --names A --data /);
  assert.doesNotMatch(verified, /--variables/);
  assert.ok(existsSync(keptOf(place)));
});

test("a plan with a fifth word off refuses with exit 3 before any touch and says how to go on", async () => {
  const place = await scene();
  const calls = join(place.dir, "calls");
  const earlier = snapshot(place);
  const off = standIn(place, "vars-off", { plan: 'print "1 0 handover 0 off"', adopt: recorder(calls, "print A") });
  const result = install(place, { PATCHBAY_SECRETS_PREBUILT: off });
  assert.equal(result.status, 3, shown(result));
  assert.ok(result.stdout.includes(OFF_REFUSED), result.stdout);
  assert.ok(!result.stdout.includes(OFF_LINE), result.stdout);
  assert.doesNotMatch(result.stdout, /Touch ID/);
  assert.deepEqual(callsOf(calls), []);
  stillAsBefore(place, earlier);
});

test("with PATCHBAY_SECRETS_DROP_VARIABLES=1 a plan with a fifth word off prints the switched-off line and updates with V = 0", async () => {
  const place = await scene();
  const calls = join(place.dir, "calls");
  const off = standIn(place, "vars-off", {
    plan: 'print "1 0 handover 0 off"', adopt: `print -r -- "$*" >> '${calls}'; print A`, verify: recorder(calls),
  });
  const result = install(place, { PATCHBAY_SECRETS_PREBUILT: off, PATCHBAY_SECRETS_DROP_VARIABLES: "1" });
  assert.equal(result.status, 0, shown(result));
  assert.ok(result.stdout.includes(OFF_LINE), result.stdout);
  assert.match(result.stdout, /secrets: moving 1 secret to the new build/);
  assert.match(callsOf(calls)[0], / --expect 1 --expect-variables 0 /);
  for (const bad of ['print "1 0 handover 0 on"', 'print "1 0 handover x"', 'print "1 0 handover 0 off more"']) {
    const other = await scene();
    const earlier = snapshot(other);
    const refused = install(other, { PATCHBAY_SECRETS_PREBUILT: standIn(other, "vars-bad", { plan: bad }) });
    assert.equal(refused.status, 3, `${bad}: ${shown(refused)}`);
    assert.match(refused.stdout, /could not say what it holds \(adopt --plan exit 70\)/, bad);
    stillAsBefore(other, earlier);
  }
});

test("a variables count that differs from the plan refuses with exit 3", async () => {
  const cases = [
    { adopt: "print A; print 'variables: J'", said: /secrets: NOT updated: the installed program's variables changed between the plan and the move \(2 planned, 1 moved\); run scripts\/secrets-install.sh again/ },
    { adopt: "print A", said: /\(2 planned, 0 moved\)/ },
    { adopt: "print A; print 'variables: J,K'; print 'something'", said: /secrets: NOT updated: adopt printed an unknown line/ },
  ];
  for (const each of cases) {
    const place = await scene();
    const earlier = snapshot(place);
    const fewer = standIn(place, "vars-fewer", { plan: 'print "1 0 handover 2"', adopt: each.adopt, verify: "exit 0" });
    const result = install(place, { PATCHBAY_SECRETS_PREBUILT: fewer });
    assert.equal(result.status, 3, `${each.adopt}: ${shown(result)}`);
    assert.match(result.stdout, each.said, each.adopt);
    stillAsBefore(place, earlier);
  }
});

test("a marker with a fourth line verifies those variables on recovery", async () => {
  const place = await withVariables();
  await agentDaemon(place);
  const oldStamp = readFileSync(stampOf(place.data), "utf8");
  const updated = install(place);
  assert.equal(updated.status, 0, shown(updated));
  const stamp = readFileSync(stampOf(place.data), "utf8");
  const newBuild = cdhashOf(installedOf(place.data));
  const marker = (vars) => `started ${hexOf(place)} ${newBuild.slice(0, 16)}\n${stamp.trim()}\nS\n${vars}\n`;
  writeFileSync(markerOf(place.data), marker("J,NOPE"));
  writeFileSync(stampOf(place.data), oldStamp);
  const unconfirmed = install(place, ABSENT);
  assert.equal(unconfirmed.status, 5, shown(unconfirmed));
  assert.match(unconfirmed.stdout, /secrets: an interrupted update could not be confirmed/);
  assert.match(unconfirmed.stderr, /NOPE: not a variable in this build/);
  assert.equal(readFileSync(markerOf(place.data), "utf8"), marker("J,NOPE"));
  writeFileSync(markerOf(place.data), marker("J,K"));
  const finished = install(place, ABSENT);
  assert.equal(finished.status, 0, shown(finished));
  assert.match(finished.stdout, /secrets: an interrupted update was completed/);
  assert.ok(!existsSync(markerOf(place.data)));
  assert.equal(readFileSync(stampOf(place.data), "utf8"), stamp);
});

test("remove refuses while the program holds variables; with PATCHBAY_SECRETS_REMOVE_ANYWAY=1 it deletes vars.sh and names patchbay-var in its last line", async () => {
  const place = await withVariables();
  await oldDaemon(place);
  assert.ok(existsSync(varsScriptOf(place.data)));
  const refused = install(place, {}, ["remove"]);
  assert.equal(refused.status, 3, shown(refused));
  assert.match(refused.stdout, /secrets: NOT removed: the installed program holds variables; removing it makes them unreadable for good; to remove anyway, run again with PATCHBAY_SECRETS_REMOVE_ANYWAY=1/);
  assert.ok(existsSync(installedOf(place.data)));
  assert.ok(existsSync(varsScriptOf(place.data)));
  const anyway = install(place, { PATCHBAY_SECRETS_REMOVE_ANYWAY: "1" }, ["remove"]);
  assert.equal(anyway.status, 0, shown(anyway));
  assert.ok(!existsSync(varsScriptOf(place.data)));
  assert.ok(!existsSync(installedOf(place.data)));
  assert.equal(anyway.stdout.trim().split("\n").pop(), REMOVED_LINE);
});
