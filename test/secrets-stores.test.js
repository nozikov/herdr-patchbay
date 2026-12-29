import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { builtSecretProgram } from "./secrets-build.mjs";
import {
  EXIT, askLater, asksOf, childEnv, cli, cliLater, filesUnder, listing, nextAsk, socketOf, startDaemon, stopDaemon, tempDir, waitFor,
} from "./secrets-rig.mjs";

const SENTINEL = "s3cr3t-SENTINEL-stores";
const OTHER_SENTINEL = "k3y-SENTINEL-stores";
const SCRIPT = 'console.log(process.env.KEY ?? "none");\n';

let program;
let root;

function dirs(name) {
  const work = join(root, name);
  mkdirSync(work, { recursive: true });
  mkdirSync(join(work, "data"), { recursive: true });
  return { data: join(work, "data"), store: join(work, "store.json"), work };
}

async function withDaemon(binary, place, extra, body) {
  const daemon = await startDaemon(binary, place.data, ["--store", `file:${place.store}`, ...extra]);
  try {
    return await body();
  } finally {
    await stopDaemon(daemon);
  }
}

async function seed(place) {
  writeFileSync(join(place.work, "print.mjs"), SCRIPT);
  await withDaemon(program, place, ["--presence", "yes"], async () => {
    const at = ["--data", place.data];
    assert.equal(cli(program, ["add", "TOKEN", "--value-stdin", "--projects", "alpha", ...at], { input: SENTINEL }).status, 0);
    assert.equal(cli(program, ["add", "KEY", "--value-stdin", ...at], { input: OTHER_SENTINEL }).status, 0);
    const pending = askLater(program, place.data, ["run", ...at, "--with", "KEY", "--", process.execPath, "print.mjs"], { cwd: place.work });
    const ask = await nextAsk(place.data);
    assert.equal(cli(program, ["answer", ask.id, "always", ...at]).status, 0);
    assert.equal((await pending.done).status, 0);
  });
}

before(async () => {
  program = await builtSecretProgram();
  root = tempDir("pbs-st-");
});

after(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});

test("with no answer the ask file appears and is gone after the wait, and run exits 77", async () => {
  const place = dirs("wait");
  writeFileSync(join(root, "print.mjs"), SCRIPT);
  const daemon = await startDaemon(program, place.data, ["--store", "memory", "--presence", "yes", "--answer-wait", "1"]);
  try {
    const at = ["--data", place.data];
    assert.equal(cli(program, ["add", "TOKEN", "--value-stdin", ...at], { input: SENTINEL }).status, 0);
    const pending = askLater(program, place.data, ["run", ...at, "--with", "TOKEN", "--", process.execPath, "print.mjs"], { cwd: root });
    await nextAsk(place.data);
    const result = await pending.done;
    assert.equal(result.status, EXIT.refused);
    assert.equal(result.stderr, "patchbay-secret: TOKEN: timeout\n");
    assert.deepEqual(listing(asksOf(place.data)), []);
    const lines = JSON.parse(cli(program, ["journal", ...at]).stdout).lines;
    assert.deepEqual(lines.map((line) => [line.name, line.result, line.reason]), [["TOKEN", "denied", "timeout"]]);
  } finally {
    await stopDaemon(daemon);
  }
});

test("with no window polling the issuer, run is refused at once as no-ui and no ask is posted", async () => {
  const place = dirs("noui");
  writeFileSync(join(root, "print.mjs"), SCRIPT);
  const daemon = await startDaemon(program, place.data, ["--store", "memory", "--presence", "yes", "--answer-wait", "5"]);
  try {
    const at = ["--data", place.data];
    assert.equal(cli(program, ["add", "TOKEN", "--value-stdin", ...at], { input: SENTINEL }).status, 0);
    const started = Date.now();
    const result = cli(program, ["run", ...at, "--with", "TOKEN", "--", process.execPath, "print.mjs"], { cwd: root });
    assert.equal(result.status, EXIT.refused);
    assert.equal(result.stderr, "patchbay-secret: TOKEN: no-ui\n");
    assert.ok(Date.now() - started < 3000);
    assert.deepEqual(listing(asksOf(place.data)), []);
    const lines = JSON.parse(cli(program, ["journal", ...at]).stdout).lines;
    assert.deepEqual(lines.map((line) => [line.name, line.result, line.reason]), [["TOKEN", "denied", "no-ui"]]);
  } finally {
    await stopDaemon(daemon);
  }
});

test("«Always» given in one project folder gives silently from another project the secret allows, and never outside its projects", async () => {
  const place = dirs("all");
  const folders = Object.fromEntries(["alpha", "beta", "gamma"].map((id) => [id, join(place.work, id)]));
  for (const folder of Object.values(folders)) mkdirSync(folder);
  const config = join(place.work, "config.json");
  writeFileSync(config, JSON.stringify({ worlds: [{ projects: Object.entries(folders).map(([id, folder]) => ({ id, folder })) }] }));
  const script = join(place.work, "print.mjs");
  writeFileSync(script, SCRIPT);
  await withDaemon(program, place, ["--presence", "yes", "--answer-wait", "1", "--config", config], async () => {
    const at = ["--data", place.data];
    const runIn = (id) => ({ args: ["run", ...at, "--with", "KEY", "--", process.execPath, script], cwd: folders[id] });
    assert.equal(cli(program, ["add", "KEY", "--value-stdin", "--projects", "alpha,beta", ...at], { input: OTHER_SENTINEL }).status, 0);
    const first = runIn("alpha");
    const pending = askLater(program, place.data, first.args, { cwd: first.cwd });
    const ask = await nextAsk(place.data);
    assert.equal(ask.project, "alpha");
    assert.equal(cli(program, ["answer", ask.id, "always", ...at]).status, 0);
    assert.equal((await pending.done).stdout, `${OTHER_SENTINEL}\n`);
    const other = runIn("beta");
    const silent = cli(program, other.args, { cwd: other.cwd });
    assert.equal(silent.status, 0, silent.stderr);
    assert.equal(silent.stdout, `${OTHER_SENTINEL}\n`);
    assert.deepEqual(listing(asksOf(place.data)), []);
    const outside = runIn("gamma");
    const refused = cli(program, outside.args, { cwd: outside.cwd });
    assert.equal(refused.status, EXIT.refused);
    assert.equal(refused.stderr, "patchbay-secret: KEY: out-of-scope\n");
    const grants = JSON.parse(cli(program, ["list", ...at]).stdout).secrets.find((row) => row.name === "KEY").grants;
    assert.deepEqual(grants.map((grant) => [grant.file, grant.project]), [[script, "alpha"]]);
  });
});

test("with --presence no, add, set, show, remove and projects all fail and change nothing", async () => {
  const place = dirs("no");
  await seed(place);
  const earlier = readFileSync(place.store);
  await withDaemon(program, place, ["--presence", "no"], () => {
    const at = ["--data", place.data];
    const runs = [
      cli(program, ["add", "NEW", "--value-stdin", ...at], { input: SENTINEL }),
      cli(program, ["set", "TOKEN", "--value-stdin", ...at], { input: OTHER_SENTINEL }),
      cli(program, ["show", "TOKEN", "--pipe", ...at]),
      cli(program, ["remove", "TOKEN", ...at]),
      cli(program, ["projects", "TOKEN", "beta", ...at]),
    ];
    for (const result of runs) {
      assert.equal(result.status, EXIT.refused, result.stderr);
      assert.equal(result.stdout, "");
    }
  });
  assert.deepEqual(readFileSync(place.store), earlier);
});

test("add replaces a secret the program cannot read, set says it is unreadable", async () => {
  const place = dirs("u");
  const locked = { writer: "00", data: Buffer.from("locked").toString("base64") };
  writeFileSync(place.store, JSON.stringify({ LOCKED: locked }));
  await withDaemon(program, place, ["--presence", "yes"], () => {
    const at = ["--data", place.data];
    const listed = JSON.parse(cli(program, ["list", ...at]).stdout).secrets;
    assert.deepEqual(listed.map((row) => [row.name, row.unreadable]), [["LOCKED", true]]);
    const changed = cli(program, ["set", "LOCKED", "--value-stdin", ...at], { input: SENTINEL });
    assert.equal(changed.status, EXIT.refused);
    assert.equal(changed.stderr, "patchbay-secret: LOCKED: unreadable\n");
    const added = cli(program, ["add", "LOCKED", "--value-stdin", ...at], { input: SENTINEL });
    assert.equal(added.status, 0, added.stderr);
    assert.equal(cli(program, ["show", "LOCKED", "--pipe", ...at]).stdout, `${SENTINEL}\n`);
    const again = cli(program, ["add", "LOCKED", "--value-stdin", ...at], { input: OTHER_SENTINEL });
    assert.equal(again.status, EXIT.refused);
  });
});

test("a client with a custom HERDR_APP_HOME and no --data is refused, and --data naming a real folder expects no test issuer", async () => {
  const appHome = tempDir("pb-");
  const folder = join(appHome, "data", "patchbay");
  const daemon = await startDaemon(program, folder, ["--store", "memory", "--presence", "yes"]);
  try {
    const custom = { env: childEnv({ HERDR_APP_HOME: appHome }) };
    const unnamed = cli(program, ["list"], custom);
    assert.equal(unnamed.status, EXIT.usage);
    assert.equal(unnamed.stdout, "");
    assert.equal(unnamed.stderr, "patchbay-secret: a custom HERDR_APP_HOME is not supported\n");
    const realNamed = cli(program, ["list", "--data", folder], custom);
    assert.equal(realNamed.status, EXIT.unavailable);
    assert.equal(realNamed.stderr, "patchbay-secret: the issuer at this folder runs in test mode\n");
    const added = cli(program, ["add", "TOKEN", "--value-stdin", "--data", folder], { ...custom, input: SENTINEL });
    assert.equal(added.status, EXIT.unavailable);
    assert.equal(added.stderr, "patchbay-secret: the issuer at this folder runs in test mode\n");
    const named = cli(program, ["list", "--data", folder]);
    assert.equal(named.status, 0, named.stderr);
    assert.equal(JSON.parse(named.stdout).test, true);
    assert.deepEqual(JSON.parse(named.stdout).secrets, []);
  } finally {
    await stopDaemon(daemon);
    rmSync(appHome, { recursive: true, force: true });
  }
});

function sentinelNowhere(place, values) {
  for (const file of filesUnder(place.data)) {
    const text = readFileSync(file, "utf8");
    for (const value of values) assert.ok(!text.includes(value), file);
  }
}

async function addWhilePending(place, args, input) {
  const typed = join(place.work, "typed");
  writeFileSync(typed, input ?? "", { mode: 0o600 });
  const stdin = openSync(typed, "r");
  const child = cliLater(program, [...args, "--data", place.data], { stdio: [stdin, "pipe", "pipe"] });
  closeSync(stdin);
  const waiting = join(place.data, "presence-waiting");
  await waitFor(() => existsSync(waiting) || child.child.exitCode !== null, "the issuer waiting for presence");
  assert.ok(existsSync(waiting), JSON.stringify(child.child.exitCode));
  sentinelNowhere(place, [SENTINEL, OTHER_SENTINEL]);
  writeFileSync(join(place.data, "presence-go"), "");
  return child.done;
}

test("while add and set wait for presence the value is in no file under the data folder, and never on stderr", async () => {
  const place = dirs("pe");
  const daemon = await startDaemon(program, place.data, ["--store", "memory", "--presence", "wait"]);
  try {
    const added = await addWhilePending(place, ["add", "TOKEN", "--value-stdin"], SENTINEL);
    assert.equal(added.status, 0, added.stderr);
    assert.ok(!added.stderr.includes(SENTINEL));
    const file = join(place.work, "value");
    writeFileSync(file, OTHER_SENTINEL, { mode: 0o600 });
    const changed = await addWhilePending(place, ["set", "TOKEN", "--value-file", file]);
    assert.equal(changed.status, 0, changed.stderr);
    assert.ok(!existsSync(file));
    sentinelNowhere(place, [SENTINEL, OTHER_SENTINEL]);
    assert.equal(daemon.output(), "");
  } finally {
    await stopDaemon(daemon);
  }
});

test("a test issuer whose socket is moved where a client looks without --data never takes the value", async () => {
  const place = dirs("moved");
  const appHome = mkdtempSync("/tmp/pb-");
  const usual = join(appHome, ".config", "herdr-app", "data", "patchbay");
  mkdirSync(join(usual, "secrets"), { recursive: true, mode: 0o700 });
  const daemon = await startDaemon(program, place.data, ["--store", "memory", "--presence", "yes"]);
  try {
    renameSync(socketOf(place.data), socketOf(usual));
    const env = childEnv({ HOME: appHome });
    delete env.HERDR_APP_HOME;
    const added = cli(program, ["add", "TOKEN", "--value-stdin"], { env, input: SENTINEL });
    assert.equal(added.status, EXIT.unavailable);
    assert.equal(added.stderr, "patchbay-secret: the issuer at this folder runs in test mode\n");
    renameSync(socketOf(usual), socketOf(place.data));
    const listed = cli(program, ["list", "--data", place.data]);
    assert.deepEqual(JSON.parse(listed.stdout).secrets, []);
    assert.ok(!listed.stdout.includes(SENTINEL));
  } finally {
    await stopDaemon(daemon);
    rmSync(appHome, { recursive: true, force: true });
  }
});
