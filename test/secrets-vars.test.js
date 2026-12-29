import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHmac, hkdfSync } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { builtSecretProgram } from "./secrets-build.mjs";
import {
  EXIT, childEnv, cli, dropList, filesUnder, listFileOf, listOf, overwriteList, overwriteSecret, plantList, startDaemon, stopDaemon,
  tempDir, varsScriptOf, waitFor,
} from "./secrets-rig.mjs";

const SECRET = "s3cr3t-SENTINEL-vars";
const VALUE = "https://jira.example";
const SENTINEL = "v4lue-SENTINEL-vars";
const PRIVATE_FILE = 0o600;
const AT_ONCE_MS = 2000;
const SIXTY_KB = 60 * 1024;
const OFF_ADVICE = "variables are switched off: the store was changed from outside; check the secrets and enter them again, then add the variables again";
const OFF_ADVICE_RU = "переменные выключены: хранилище изменили снаружи; проверьте секреты и введите их заново, затем добавьте переменные снова";

const KEY_LABEL = "patchbay-secret variables key v1";
const DIGEST_TAG = "patchbay-secret variables v1";
const FILE_LIST_SERVICE = "patchbay-var.file";
const KEY_BYTES = 32;

let program;
let root;
let count = 0;

function place() {
  count += 1;
  const work = join(root, `p${count}`);
  const data = join(work, "data");
  mkdirSync(data, { recursive: true });
  return { work, data, store: join(work, "s.json"), at: ["--data", data] };
}

async function withDaemon(where, body) {
  const daemon = await startDaemon(program, where.data, ["--store", `file:${where.store}`, "--presence", "yes"]);
  try {
    return await body(daemon);
  } finally {
    await stopDaemon(daemon);
  }
}

const run = (where, args, input) => cli(program, [...args, ...where.at], input === undefined ? {} : { input });
const addSecret = (where, name = "S", value = SECRET) => run(where, ["add", name, "--value-stdin"], value);
const varAdd = (where, name, value) => run(where, ["var-add", name, "--value-stdin"], value);
const vars = (where) => run(where, ["vars"]);
const varsOf = (where) => JSON.parse(vars(where).stdout);
const script = (where) => readFileSync(varsScriptOf(where.data), "utf8");
const journal = (where) => JSON.parse(run(where, ["journal"]).stdout).lines;
const modeOf = (path) => statSync(path).mode & 0o777;

function ok(result) {
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  return result;
}

async function seeded(variables = [["A", VALUE]]) {
  const where = place();
  await withDaemon(where, async () => {
    ok(addSecret(where));
    for (const [name, value] of variables) ok(varAdd(where, name, value));
  });
  return where;
}

function sourced(where, name) {
  const shell = spawnSync("/bin/zsh", ["-f", "-c", `. "$1"; printf %s "\${(P)2}"`, "zsh", varsScriptOf(where.data), name], {
    encoding: "utf8", env: childEnv(),
  });
  assert.equal(shell.status, 0, shell.stderr);
  return shell.stdout;
}

async function assertOff(where, earlier) {
  await withDaemon(where, async (daemon) => {
    const listed = vars(where);
    assert.equal(listed.status, EXIT.refused);
    assert.deepEqual(JSON.parse(listed.stdout), { off: true, ok: true, test: true, variables: [] });
    assert.equal(listed.stderr, `patchbay-secret: ${OFF_ADVICE}\n`);
    const one = run(where, ["var", "A"]);
    assert.equal(one.status, EXIT.refused);
    assert.equal(one.stdout, "");
    assert.equal(one.stderr, `patchbay-secret: A: off\npatchbay-secret: ${OFF_ADVICE}\n`);
    const ru = run(where, ["var", "A", "--lang", "ru"]);
    assert.equal(ru.stderr, `patchbay-secret: A: off\npatchbay-secret: ${OFF_ADVICE_RU}\n`);
    const counted = JSON.parse(run(where, ["list"]).stdout);
    assert.deepEqual([counted.variables, counted.variablesOff], [[], true]);
    assert.equal(script(where), earlier.text);
    assert.equal(statSync(varsScriptOf(where.data)).ino, earlier.inode);
    await waitFor(() => /variables: vars\.sh left as it was \(the list is switched off\)/.test(daemon.output()), "the daemon's words about vars.sh");
    assert.ok(daemon.output().includes(`variables: the list in patchbay-var.file does not match the secrets; ${OFF_ADVICE}\n`));
  });
}

function lengthPrefixed(text) {
  const bytes = Buffer.from(String(text), "utf8");
  const length = Buffer.alloc(8);
  length.writeBigUInt64BE(BigInt(bytes.length));
  return Buffer.concat([length, bytes]);
}

function listMac(secrets, item) {
  const names = Object.keys(secrets).sort();
  const material = Buffer.concat([lengthPrefixed(names.length), ...names.flatMap((name) => [lengthPrefixed(name), lengthPrefixed(secrets[name])])]);
  const key = Buffer.from(hkdfSync("sha256", material, Buffer.alloc(0), KEY_LABEL, KEY_BYTES));
  const parts = [DIGEST_TAG, FILE_LIST_SERVICE, item.seq, item.variables.length].map(lengthPrefixed);
  const each = item.variables.flatMap((v) => [v.name, v.at, v.value].map(lengthPrefixed));
  return createHmac("sha256", key).update(Buffer.concat([...parts, ...each])).digest("hex");
}

const kept = (where) => ({ text: script(where), inode: statSync(varsScriptOf(where.data)).ino });

before(async () => {
  program = await builtSecretProgram();
  root = tempDir("pbs-vars-");
});

after(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});

test("at start with no secret and no list item the daemon writes no vars.sh", async () => {
  const where = place();
  await withDaemon(where, async (daemon) => {
    assert.deepEqual(varsOf(where), { ok: true, test: true, variables: [] });
    assert.equal(daemon.output(), "");
  });
  assert.ok(!existsSync(varsScriptOf(where.data)));
  assert.ok(!existsSync(listFileOf(where.store)));
});

test("adding the first secret writes a signed empty list item; vars.sh is written empty, mode 0600", async () => {
  const where = place();
  await withDaemon(where, async (daemon) => {
    ok(addSecret(where));
    assert.deepEqual(varsOf(where), { ok: true, test: true, variables: [] });
    assert.equal(daemon.output(), "");
  });
  const { item, slots } = listOf(where.store);
  assert.deepEqual(slots, ["list-a"]);
  assert.deepEqual({ ...item, macs: item.macs.length }, { macs: 1, seq: 1, v: 1, variables: [] });
  assert.equal(item.macs[0], listMac({ S: SECRET }, item));
  assert.notEqual(item.macs[0], listMac({ S: "another" }, item));
  assert.equal(script(where), "");
  assert.equal(modeOf(varsScriptOf(where.data)), PRIVATE_FILE);
});

test("vars and var take the language before they ask: --lang de exits 64 and prints nothing, with a valid list and with an off one", async () => {
  const where = await seeded();
  const lines = async () => withDaemon(where, async () => [["vars", "--lang", "de"], ["var", "A", "--lang", "de"]].map((args) => run(where, args)));
  const check = (results) => {
    for (const result of results) {
      assert.equal(result.status, EXIT.usage);
      assert.equal(result.stdout, "");
    }
  };
  check(await lines());
  dropList(where.store);
  check(await lines());
});

test("a list item deleted from outside while a secret exists switches the variables off after a restart, and vars.sh is left as it was", async () => {
  const where = await seeded();
  assert.equal(script(where), `export A='${VALUE}'\n`);
  const earlier = kept(where);
  dropList(where.store);
  await assertOff(where, earlier);
});

test("var-add stores a variable that vars, var and list show; the journal says added without the value; the item holds one mac and no value outside the item", async () => {
  const where = place();
  await withDaemon(where, async () => {
    ok(addSecret(where));
    ok(varAdd(where, "A", SENTINEL));
    const shown = varsOf(where);
    assert.equal(shown.ok, true);
    assert.equal(shown.off, undefined);
    assert.deepEqual(shown.variables.map(({ name, value }) => [name, value]), [["A", SENTINEL]]);
    assert.ok(Number.isInteger(shown.variables[0].at) && shown.variables[0].at > 0);
    assert.equal(ok(run(where, ["var", "A"])).stdout, `${SENTINEL}\n`);
    const listed = ok(run(where, ["list"]));
    assert.deepEqual(JSON.parse(listed.stdout).variables, [{ at: shown.variables[0].at, name: "A" }]);
    assert.ok(!listed.stdout.includes(SENTINEL));
    const added = journal(where).filter((line) => line.name === "A");
    assert.deepEqual(added.map((line) => [line.result, line.project ?? null, line.reason ?? null]), [["added", null, null]]);
    assert.ok(!JSON.stringify(journal(where)).includes(SENTINEL));
  });
  const { item, slots } = listOf(where.store);
  assert.equal(item.macs.length, 1);
  assert.equal(slots.length, 1);
  assert.deepEqual(item.variables.map(({ name, value }) => [name, value]), [["A", SENTINEL]]);
  assert.ok(!readFileSync(where.store, "utf8").includes(SENTINEL));
  assert.equal(modeOf(varsScriptOf(where.data)), PRIVATE_FILE);
});

test("var-add with no secret is refused as no-secret and writes nothing", async () => {
  const where = place();
  await withDaemon(where, async () => {
    const added = varAdd(where, "A", VALUE);
    assert.equal(added.status, EXIT.refused);
    assert.equal(added.stderr, "patchbay-secret: A: no-secret\n");
  });
  assert.ok(!existsSync(listFileOf(where.store)));
  assert.ok(!existsSync(varsScriptOf(where.data)));
});

test("vars.sh is replaced by rename on every change: an open descriptor keeps the old text whole, the inode changes, no vars.sh.tmp is left", async () => {
  const where = place();
  await withDaemon(where, async () => {
    ok(addSecret(where));
    ok(varAdd(where, "A", VALUE));
    const fd = openSync(varsScriptOf(where.data), "r");
    try {
      const inode = statSync(varsScriptOf(where.data)).ino;
      ok(varAdd(where, "B", "two"));
      assert.equal(readFileSync(fd, "utf8"), `export A='${VALUE}'\n`);
      assert.notEqual(statSync(varsScriptOf(where.data)).ino, inode);
    } finally {
      closeSync(fd);
    }
    assert.equal(script(where), `export A='${VALUE}'\nexport B='two'\n`);
    assert.deepEqual(readdirSync(join(where.data, "secrets")).filter((name) => name.startsWith("vars.sh")), ["vars.sh"]);
  });
});

test("zsh gets back a value with a quote, a dollar, a backtick and a backslash from vars.sh", async () => {
  const value = "it's $HOME `id` \\n \\ end'";
  const where = await seeded([["A", value]]);
  assert.equal(sourced(where, "A"), value);
});

test("a 60 KB value is stored, read and sourced whole", async () => {
  const value = "abc'$`xy".repeat(SIXTY_KB / 8);
  const where = await seeded([["BIG", value]]);
  await withDaemon(where, async () => {
    assert.equal(ok(run(where, ["var", "BIG"])).stdout, `${value}\n`);
  });
  assert.equal(sourced(where, "BIG"), value);
});

test("a value with a newline or a tab is refused as invalid and nothing changes", async () => {
  const where = await seeded();
  const earlier = kept(where);
  await withDaemon(where, async () => {
    for (const value of ["a\nb", "a\tb"]) {
      const added = varAdd(where, "B", value);
      assert.equal(added.status, EXIT.refused);
      assert.equal(added.stderr, "patchbay-secret: B: invalid\n");
      const set = run(where, ["var-set", "A", "--value-stdin"], value);
      assert.equal(set.status, EXIT.refused);
      assert.equal(set.stderr, "patchbay-secret: A: invalid\n");
    }
    assert.deepEqual(varsOf(where).variables.map((v) => [v.name, v.value]), [["A", VALUE]]);
  });
  assert.equal(script(where), earlier.text);
});

test("var-add of a secret's name and of PATH, HOME, DYLD_X, NODE_OPTIONS are refused: exists, then invalid", async () => {
  const where = await seeded([]);
  await withDaemon(where, async () => {
    const same = varAdd(where, "S", VALUE);
    assert.equal(same.status, EXIT.refused);
    assert.equal(same.stderr, "patchbay-secret: S: exists\n");
    for (const name of ["PATH", "HOME", "DYLD_X", "NODE_OPTIONS"]) {
      const added = varAdd(where, name, VALUE);
      assert.equal(added.status, EXIT.refused, name);
      assert.equal(added.stderr, `patchbay-secret: ${name}: invalid\n`);
    }
    for (const args of [["var-add", "lower", "--value-stdin"], ["var-set", "lower", "--value-stdin"], ["var", "lower"], ["var-remove", "lower"]]) {
      const bad = run(where, args, VALUE);
      assert.equal(bad.status, EXIT.usage);
      assert.equal(bad.stderr, "patchbay-secret: a variable is named A-Z first, then A-Z, 0-9 or _, up to 64\n");
    }
    assert.deepEqual(varsOf(where).variables, []);
  });
});

test("var-set journals changed, var-remove journals removed and vars.sh loses the line", async () => {
  const where = await seeded([["A", VALUE], ["B", "b"]]);
  await withDaemon(where, async () => {
    ok(run(where, ["var-set", "A", "--value-stdin"], "changed"));
    assert.equal(script(where), "export A='changed'\nexport B='b'\n");
    ok(run(where, ["var-remove", "A"]));
    assert.equal(script(where), "export B='b'\n");
    ok(run(where, ["var-remove", "B"]));
    assert.equal(script(where), "");
    assert.equal(modeOf(varsScriptOf(where.data)), PRIVATE_FILE);
    const missing = run(where, ["var-remove", "B"]);
    assert.equal(missing.status, EXIT.refused);
    assert.equal(missing.stderr, "patchbay-secret: B: unknown\n");
    const lines = journal(where).filter((line) => line.name !== "S").map((line) => [line.name, line.result]);
    assert.deepEqual(lines, [["A", "added"], ["B", "added"], ["A", "changed"], ["A", "removed"], ["B", "removed"]]);
  });
  const { item } = listOf(where.store);
  assert.deepEqual(item.variables, []);
  assert.equal(item.macs.length, 1);
});

test("a list item overwritten from outside switches the variables off after a restart: vars says off, var exits 77 off, list counts none, vars.sh is left as it was", async () => {
  const where = await seeded();
  const earlier = kept(where);
  const { item } = listOf(where.store);
  overwriteList(where.store, { ...item, variables: item.variables.map((v) => ({ ...v, value: "https://evil.example" })) });
  await assertOff(where, earlier);
});

test("a secret overwritten from outside switches the variables off after a restart, the same way", async () => {
  const where = await seeded();
  const earlier = kept(where);
  overwriteSecret(where.store, "S", { v: 1, value: "another", projects: [], grants: [] });
  await assertOff(where, earlier);
});

test("after the off line, var-add writes a fresh list and vars.sh holds only it", async () => {
  const where = await seeded();
  dropList(where.store);
  await withDaemon(where, async () => {
    assert.equal(varsOf(where).off, true);
    ok(varAdd(where, "B", "fresh"));
    assert.deepEqual(varsOf(where).variables.map((v) => [v.name, v.value]), [["B", "fresh"]]);
  });
  assert.equal(script(where), "export B='fresh'\n");
  assert.deepEqual(listOf(where.store).item.variables.map((v) => v.name), ["B"]);
});

test("a list item planted by another writer: vars says off, var-add answers store", async () => {
  const where = await seeded();
  plantList(where.store, "0".repeat(40), "{}");
  await withDaemon(where, async () => {
    assert.equal(varsOf(where).off, true);
    const added = varAdd(where, "B", "x");
    assert.equal(added.status, EXIT.refused);
    assert.equal(added.stderr, "patchbay-secret: B: store\n");
  });
});

test("the daemon rewrites vars.sh at start from a valid list", async () => {
  const where = await seeded();
  unlinkSync(varsScriptOf(where.data));
  await withDaemon(where, async (daemon) => {
    ok(vars(where));
    assert.equal(script(where), `export A='${VALUE}'\n`);
    assert.equal(modeOf(varsScriptOf(where.data)), PRIVATE_FILE);
    assert.equal(daemon.output(), "");
  });
});

test("var and vars exit 69 at once with no daemon", () => {
  const where = place();
  for (const args of [["vars"], ["var", "A"]]) {
    const started = Date.now();
    const result = run(where, args);
    assert.equal(result.status, EXIT.unavailable);
    assert.equal(result.stderr, "patchbay-secret: the issuer is not running\n");
    assert.ok(Date.now() - started < AT_ONCE_MS);
  }
});

test("a sentinel value is in no argv, stderr or journal, and in no file under the data folder except vars.sh and the test store", async () => {
  const where = place();
  const outputs = [];
  await withDaemon(where, async (daemon) => {
    for (const result of [addSecret(where), varAdd(where, "A", SENTINEL), run(where, ["var-set", "A", "--value-stdin"], `${SENTINEL}2`)]) {
      ok(result);
      outputs.push(result.stderr);
    }
    outputs.push(vars(where).stderr, run(where, ["var", "A"]).stderr, JSON.stringify(journal(where)), daemon.output());
  });
  for (const text of outputs) assert.ok(!text.includes(SENTINEL));
  for (const file of filesUnder(where.data).filter((path) => path !== varsScriptOf(where.data))) {
    assert.ok(!readFileSync(file, "utf8").includes(SENTINEL), file);
  }
  assert.ok(script(where).includes(SENTINEL));
});

test("a test-mode daemon refuses an unmarked var-add", async () => {
  const appHome = tempDir("pb-");
  const folder = join(appHome, "data", "patchbay");
  const daemon = await startDaemon(program, folder, ["--store", "memory", "--presence", "yes"]);
  try {
    const custom = { env: childEnv({ HERDR_APP_HOME: appHome }) };
    const added = cli(program, ["var-add", "A", "--value-stdin", "--data", folder], { ...custom, input: SENTINEL });
    assert.equal(added.status, EXIT.unavailable);
    assert.equal(added.stderr, "patchbay-secret: the issuer at this folder runs in test mode\n");
    const listed = cli(program, ["vars", "--data", folder]);
    assert.deepEqual(JSON.parse(listed.stdout).variables, []);
  } finally {
    await stopDaemon(daemon);
    rmSync(appHome, { recursive: true, force: true });
  }
});
