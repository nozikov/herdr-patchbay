import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { builtSecretProgram } from "./secrets-build.mjs";
import { EXIT, askLater, childEnv, cli, listOf, nextAsk, overwriteList, startDaemon, stopDaemon, tempDir } from "./secrets-rig.mjs";

const SECRET = "s3cr3t-SENTINEL-run";
const VALUE = "https://jira.example";
const SENTINEL = "v4lue-SENTINEL-run";
const SIXTY_KB = 60 * 1024;
const PRINT = "console.log(JSON.stringify({ A: process.env.A ?? null, B: process.env.B ?? null, L: process.env.PATCHBAY_VARIABLES ?? null }));\n";
const ARGV_PRINT = [
  'import { execFileSync } from "node:child_process";',
  'const ps = execFileSync("/bin/ps", ["-o", "args=", "-p", String(process.pid)], { encoding: "utf8" });',
  "console.log(JSON.stringify({ argv: process.argv, ps, A: process.env.A ?? null }));",
  "",
].join("\n");
const WRAPPER = [
  'case ",$PATCHBAY_VARIABLES," in *,A,*) ;; *) echo "A is not a stored variable" >&2; exit 1 ;; esac',
  '[ -n "$A" ] || exit 1',
  'printf "sent to %s\\n" "$A"',
  "",
].join("\n");
const ZSHENV_LINE = 'f="$HOME/.config/herdr-app/data/patchbay/secrets/vars.sh"; [ -z "${PATCHBAY_VARIABLES+x}" ] && [ -r "$f" ] && . "$f"; unset f\n';
const NODE_PRINT = [process.execPath, "print.mjs"];
const WRAPPED = ["/bin/sh", "wrapper.sh"];

let program;
let root;
let count = 0;

function place() {
  count += 1;
  const work = join(root, `r${count}`);
  const data = join(work, "data");
  mkdirSync(data, { recursive: true });
  writeFileSync(join(work, "print.mjs"), PRINT);
  writeFileSync(join(work, "argv.mjs"), ARGV_PRINT);
  writeFileSync(join(work, "wrapper.sh"), WRAPPER);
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
const runArgs = (where, command, names = "S") => ["run", ...where.at, "--with", names, "--", ...command];
const options = (where, env) => ({ cwd: where.work, env: childEnv(env), encoding: "utf8" });

function ok(result) {
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  return result;
}

async function answered(where, command, env = {}, choice = "always") {
  const pending = askLater(program, where.data, runArgs(where, command), options(where, env));
  const ask = await nextAsk(where.data);
  ok(cli(program, ["answer", ask.id, choice, ...where.at]));
  return pending.done;
}

const runNow = (where, command = NODE_PRINT, env = {}) => cli(program, runArgs(where, command), options(where, env));
const printed = (result) => JSON.parse(ok(result).stdout);
const listedNames = (where) => JSON.parse(ok(run(where, ["vars"])).stdout).variables.map((v) => v.name);

async function seeded(variables = [["A", VALUE], ["B", "b"]]) {
  const where = place();
  await withDaemon(where, async () => {
    ok(run(where, ["add", "S", "--value-stdin"], SECRET));
    for (const [name, value] of variables) ok(run(where, ["var-add", name, "--value-stdin"], value));
  });
  return where;
}

before(async () => {
  program = await builtSecretProgram();
  root = tempDir("pbs-vr-");
});

after(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});

test("run overwrites an inherited value of every stored variable and names them in PATCHBAY_VARIABLES", async () => {
  const where = await seeded();
  await withDaemon(where, async () => {
    const result = await answered(where, NODE_PRINT, { A: "forged", B: "forged", PATCHBAY_VARIABLES: "X" });
    assert.deepEqual(printed(result), { A: VALUE, B: "b", L: "A,B" });
  });
});

test("secret add, set and remove keep the variables: after each, a restart still lists A and run still sets it", async () => {
  const where = await seeded([["A", VALUE]]);
  await withDaemon(where, async () => {
    assert.deepEqual(printed(await answered(where, NODE_PRINT)), { A: VALUE, B: null, L: "A" });
  });
  const steps = [["add", "T", "--value-stdin"], ["set", "S", "--value-stdin"], ["remove", "T"]];
  for (const step of steps) {
    await withDaemon(where, async () => {
      ok(run(where, step, `${step[0]}-value`));
    });
    await withDaemon(where, async (daemon) => {
      assert.deepEqual(listedNames(where), ["A"], step[0]);
      assert.deepEqual(printed(runNow(where, NODE_PRINT, { A: "forged" })), { A: VALUE, B: null, L: "A" }, step[0]);
      assert.equal(daemon.output(), "", step[0]);
    });
    assert.equal(listOf(where.store).item.macs.length, 1, step[0]);
  }
});

test("removing the last secret while A exists is refused as last-secret; after var-remove A it goes", async () => {
  const where = await seeded([["A", VALUE]]);
  await withDaemon(where, async () => {
    const refused = run(where, ["remove", "S"]);
    assert.equal(refused.status, EXIT.refused);
    assert.equal(refused.stderr, "patchbay-secret: S: last-secret\n");
    assert.equal(JSON.parse(run(where, ["list"]).stdout).secrets.length, 1);
    ok(run(where, ["var-remove", "A"]));
    ok(run(where, ["remove", "S"]));
    assert.deepEqual(JSON.parse(run(where, ["list"]).stdout).secrets, []);
  });
  assert.equal(listOf(where.store), null);
});

test("with an invalid list run sets no variable: an inherited A=evil reaches the child and PATCHBAY_VARIABLES is empty, so the sample wrapper refuses", async () => {
  const where = await seeded();
  const { item } = listOf(where.store);
  overwriteList(where.store, { ...item, variables: item.variables.map((v) => ({ ...v, value: "https://evil.example" })) });
  await withDaemon(where, async () => {
    assert.deepEqual(printed(await answered(where, NODE_PRINT, { A: "evil" })), { A: "evil", B: null, L: "" });
    const wrapped = await answered(where, WRAPPED, { A: "evil" });
    assert.equal(wrapped.status, 1);
    assert.equal(wrapped.stdout, "");
    assert.equal(wrapped.stderr, "A is not a stored variable\n");
  });
});

test("a deleted variable is absent from PATCHBAY_VARIABLES, so a wrapper following the rule refuses", async () => {
  const where = await seeded();
  await withDaemon(where, async () => {
    const stored = await answered(where, WRAPPED, { A: "evil" });
    assert.equal(ok(stored).stdout, `sent to ${VALUE}\n`);
    ok(run(where, ["var-remove", "A"]));
    const refused = runNow(where, WRAPPED, { A: "evil" });
    assert.equal(refused.status, 1);
    assert.equal(refused.stdout, "");
    assert.deepEqual(printed(await answered(where, NODE_PRINT, { A: "evil" })), { A: "evil", B: "b", L: "B" });
  });
});

test("a #!/bin/zsh granted script keeps run's values: the .zshenv line skips vars.sh inside run", async () => {
  const where = await seeded([["A", VALUE]]);
  const home = join(where.work, "home");
  const stale = join(home, ".config", "herdr-app", "data", "patchbay", "secrets");
  mkdirSync(stale, { recursive: true });
  writeFileSync(join(stale, "vars.sh"), "export A='stale'\n", { mode: 0o600 });
  writeFileSync(join(home, ".zshenv"), ZSHENV_LINE);
  writeFileSync(join(where.work, "rereads.zsh"), `HOME='${home}'\n. "$HOME/.zshenv"\nprint -r -- "$A"\n`);
  const outside = spawnSync("/bin/zsh", ["-f", "rereads.zsh"], options(where, { A: "inherited" }));
  assert.equal(outside.stdout, "stale\n", outside.stderr);
  await withDaemon(where, async () => {
    const inside = await answered(where, ["/bin/zsh", "-f", "rereads.zsh"], { A: "inherited" }, "once");
    assert.equal(ok(inside).stdout, `${VALUE}\n`);
  });
});

test("a command not started through run keeps the inherited value", async () => {
  const where = await seeded();
  const plain = spawnSync(process.execPath, ["print.mjs"], options(where, { A: "evil" }));
  assert.deepEqual(printed(plain), { A: "evil", B: null, L: null });
});

test("with no variables PATCHBAY_VARIABLES is set empty and a forged one is replaced", async () => {
  const where = await seeded([]);
  await withDaemon(where, async () => {
    assert.deepEqual(printed(await answered(where, NODE_PRINT, { PATCHBAY_VARIABLES: "A,B" })), { A: null, B: null, L: "" });
  });
});

test("run --with PATCHBAY_VARIABLES exits 64 with its own line", () => {
  const where = place();
  for (const names of ["PATCHBAY_VARIABLES", "S,PATCHBAY_VARIABLES"]) {
    const result = cli(program, runArgs(where, NODE_PRINT, names), options(where, {}));
    assert.equal(result.status, EXIT.usage, names);
    assert.equal(result.stdout, "");
    assert.equal(result.stderr, "patchbay-secret: PATCHBAY_VARIABLES is set by run itself and is never given as a secret\n");
  }
});

test("a variable value is not in the launcher's argv", async () => {
  const where = await seeded([["A", SENTINEL]]);
  await withDaemon(where, async (daemon) => {
    const shown = printed(await answered(where, [process.execPath, "argv.mjs"]));
    assert.equal(shown.A, SENTINEL);
    assert.ok(!JSON.stringify(shown.argv).includes(SENTINEL));
    assert.ok(!shown.ps.includes(SENTINEL));
    assert.ok(!daemon.output().includes(SENTINEL));
  });
});

test("run still starts a granted command with a 60 KB variable stored", async () => {
  const big = "abc'$`xy".repeat(SIXTY_KB / 8);
  const where = await seeded([["A", big]]);
  await withDaemon(where, async () => {
    assert.deepEqual(printed(await answered(where, NODE_PRINT)), { A: big, B: null, L: "A" });
  });
});
