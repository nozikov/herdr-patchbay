import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, linkSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { builtSecretProgram } from "./secrets-build.mjs";
import {
  EXIT, cdhashOf, cli, handoverSocketOf, otherBuild, routedTo, signedCopy, socketOf, stagedCopy, stagedProgramOf, startDaemon, stopDaemon,
  tempDir, waitFor,
} from "./secrets-rig.mjs";
import {
  adoptWatched, bundleAt, handoverReady, installedOf, journalOf, movedNames, plainCopy, seedStore,
} from "./secrets-adopt-rig.mjs";

const TOKEN = "s3cr3t-SENTINEL-guard";
const KEY = "k3y-SENTINEL-guard";
const INFO_PLIST = fileURLToPath(new URL("../scripts/Patchbay.Info.plist", import.meta.url));
const DENIED = "patchbay-secret: handover: denied\n";
const GUARD_MESSAGE = /^patchbay-secret: (a test store and --presence yes\|no\|wait need an existing --data folder of yours other than|--presence yes\|no\|wait needs a test store|the keychain store needs the real data folder)/;

let program;
let old;
let root;
let giver;
const daemons = [];

function folder(name) {
  const path = join(root, name, "data");
  mkdirSync(path, { recursive: true });
  return path;
}

async function giving(name) {
  const data = folder(name);
  const seed = { work: join(root, name), data, store: join(root, name, "old.json") };
  await seedStore(old, seed, { token: TOKEN, key: KEY });
  const daemon = await startDaemon(old, data, ["--store", `file:${seed.store}`, "--presence", "wait"]);
  daemons.push(daemon);
  await waitFor(() => handoverReady(data), "handover.sock");
  return { data, from: plainCopy(old, installedOf(data)), newStore: join(root, name, "new.json"), daemon };
}

function assertDeniedQuietly(result, what) {
  assert.equal(result.status, EXIT.refused, `${what}: ${result.stderr}`);
  assert.equal(result.stderr, DENIED, what);
  assert.equal(result.stdout, "", what);
  assert.equal(result.asked, 0, what);
  assert.equal(existsSync(giver.newStore), false, what);
  assert.deepEqual(movedNames(old, giver.data), [], what);
}

before(async () => {
  program = await builtSecretProgram();
  root = tempDir("pbs-ag-");
  old = otherBuild(program, join(root, "old-secret"));
  giver = await giving("giver");
});

after(async () => {
  for (const daemon of daemons) await stopDaemon(daemon);
  if (root) rmSync(root, { recursive: true, force: true });
});

test("adopt run from a copy outside bin/new is refused denied by the giver and asks no Touch ID", async () => {
  const outside = signedCopy(program, join(root, "outside", "patchbay-secret"));
  assertDeniedQuietly(await adoptWatched(outside, giver), "outside");
});

test("adopt run through a link at the staged path is refused denied by the giver", async () => {
  const outside = signedCopy(program, join(root, "linked", "patchbay-secret"));
  mkdirSync(join(stagedProgramOf(giver.data), ".."), { recursive: true });
  symlinkSync(outside, stagedProgramOf(giver.data));
  try {
    assertDeniedQuietly(await adoptWatched(stagedProgramOf(giver.data), giver), "link");
  } finally {
    rmSync(join(giver.data, "secrets", "bin", "new"), { recursive: true, force: true });
  }
});

test("adopt at the staged path of another data folder is refused denied by the giver", async () => {
  const elsewhere = stagedCopy(program, folder("el"));
  assertDeniedQuietly(await adoptWatched(elsewhere, giver), "elsewhere");
});

test("the giver's own build at its own bin/new cannot take: adopt stops at --from, and a list through handover.sock gets no record", async () => {
  const same = plainCopy(old, stagedProgramOf(giver.data));
  try {
    assert.equal(cdhashOf(same), cdhashOf(old));
    const own = await adoptWatched(same, giver);
    assert.equal(own.status, EXIT.usage, own.stderr);
    assert.equal(own.stderr, "patchbay-secret: --from is this very build: there is nothing to adopt\n");
    const legacy = await adoptWatched(same, giver, ["--legacy"]);
    assert.equal(legacy.status, EXIT.usage, legacy.stderr);
    assert.equal(legacy.stderr, "patchbay-secret: --from is this very build: there is nothing to adopt\n");
    assert.equal(legacy.stdout, "");
    assert.equal(legacy.asked, 0);
    const listed = cli(same, ["list", "--data", routedTo(handoverSocketOf(giver.data), folder("sr"))]);
    assert.ok([EXIT.refused, EXIT.unavailable].includes(listed.status), listed.stderr);
    if (listed.stdout) assert.deepEqual(JSON.parse(listed.stdout), { ok: false, reason: "denied", test: true });
    assert.ok(!listed.stdout.includes(TOKEN));
    assert.equal(existsSync(join(giver.data, "presence-waiting")), false);
    assert.deepEqual(movedNames(old, giver.data), []);
  } finally {
    rmSync(join(giver.data, "secrets", "bin", "new"), { recursive: true, force: true });
  }
});

test("own-build handover reaches no issuer.sock: adopt finds its own build there, not --from, and sends nothing", async () => {
  const issuerData = folder("oi");
  daemons.push(await startDaemon(program, issuerData, ["--store", "memory", "--presence", "wait"]));
  const route = folder("or");
  mkdirSync(join(route, "secrets"), { recursive: true });
  linkSync(socketOf(issuerData), handoverSocketOf(route));
  const place = { data: route, from: plainCopy(old, installedOf(route)), newStore: join(root, "or", "new.json") };
  const result = await adoptWatched(stagedCopy(program, route), place, [], issuerData);
  assert.equal(result.status, EXIT.unavailable, result.stderr);
  assert.match(result.stderr, /^patchbay-secret: the program on the handover socket is not /);
  assert.equal(result.asked, 0);
  assert.ok(journalOf(program, issuerData).every((line) => line.result !== "moved"));
  const same = plainCopy(program, installedOf(route));
  const self = await adoptWatched(stagedCopy(program, route), { ...place, from: same });
  assert.equal(self.status, EXIT.usage);
});

test("adopt from a staged copy signed as a whole Patchbay.app bundle with Info.plist is accepted by the giver", async () => {
  const bundled = await giving("bd");
  const inside = bundleAt(program, bundled.data, INFO_PLIST);
  const shown = cli("/usr/bin/codesign", ["-dvvv", join(bundled.data, "secrets", "bin", "new", "Patchbay.app")]);
  assert.match(shown.stderr, /^Identifier=tech\.patchbay\.secret$/m);
  assert.match(shown.stderr, /^Info\.plist entries=/m);
  const adopted = await adoptWatched(inside, bundled);
  assert.equal(adopted.status, 0, adopted.stderr);
  assert.equal(adopted.stdout, "KEY,TOKEN\n");
  assert.equal(adopted.asked, 1);
  assert.deepEqual(movedNames(old, bundled.data).sort(), ["KEY", "TOKEN"]);
});

test("adopt without a test store refuses a test data folder, a test store refuses the real one, and --from must be the installed other build", () => {
  const home = mkdtempSync(join(tmpdir(), "pbs-home-"));
  try {
    const real = join(home, "data", "patchbay");
    mkdirSync(real, { recursive: true });
    const env = { ...process.env, HOME: home, HERDR_APP_HOME: join(home, "elsewhere") };
    const realEnv = { ...env, HERDR_APP_HOME: home };
    const other = join(home, "other");
    mkdirSync(other);
    const runs = [
      [realEnv, ["adopt", "--from", installedOf(real), "--data", real, "--store", "memory", "--presence", "yes"]],
      [realEnv, ["adopt", "--from", installedOf(real), "--store", "memory"]],
      [env, ["adopt", "--from", installedOf(other), "--data", other]],
      [env, ["adopt", "--plan", "--from", installedOf(other), "--data", other, "--presence", "yes"]],
    ];
    for (const [runEnv, args] of runs) {
      const result = cli(program, args, { env: runEnv });
      assert.equal(result.status, EXIT.usage, args.join(" "));
      assert.match(result.stderr, GUARD_MESSAGE, args.join(" "));
    }
    assert.ok(!existsSync(join(real, "secrets")));
    const store = ["--data", other, "--store", "memory", "--presence", "yes"];
    const from = (path) => cli(program, ["adopt", "--from", path, ...store], { env });
    assert.match(from(join(root, "old-secret")).stderr, /^patchbay-secret: --from is the installed program /);
    const installed = plainCopy(old, installedOf(other));
    symlinkSync(installed, join(other, "pointer"));
    assert.match(from(join(other, "pointer")).stderr, /^patchbay-secret: --from is the installed program /);
    assert.equal(from(installed).status, EXIT.unavailable);
    assert.equal(cli(program, ["adopt", ...store], { env }).stderr, "patchbay-secret: adopt needs --from <the installed program>\n");
    assert.equal(cli(program, ["adopt", "--verify", ...store], { env }).status, EXIT.usage);
    assert.equal(cli(program, ["adopt", "--plan", "--verify", "--from", installedOf(other), ...store], { env }).status, EXIT.usage);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
