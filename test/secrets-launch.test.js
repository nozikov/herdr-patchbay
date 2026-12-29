import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { userInfo } from "node:os";
import { join } from "node:path";
import { builtSecretProgram } from "./secrets-build.mjs";
import { EXIT, askLater, childEnv, cli, cliLater, nextAsk, pollAsks, startDaemon, stopDaemon, tempDir } from "./secrets-rig.mjs";

const SENTINEL = "s3cr3t-SENTINEL-launch";
const SHELLS = ["/bin/sh", "/bin/bash"].filter((shell) => existsSync(shell));
const HOME_SCRIPT = "console.log(JSON.stringify({ home: process.env.HOME ?? null, userSite: process.env.PYTHONNOUSERSITE ?? null, value: process.env.TOKEN ?? null }));\n";

let program;
let data;
let work;
let daemon;

const at = () => ["--data", data];
const runArgs = (command) => ["run", ...at(), "--with", "TOKEN", "--", ...command];

async function answered(command, choice, options) {
  const pending = askLater(program, data, runArgs(command), options);
  const ask = await nextAsk(data);
  assert.equal(cli(program, ["answer", ask.id, choice, ...at()]).status, 0);
  return { ask, result: await pending.done };
}

before(async () => {
  program = await builtSecretProgram();
  data = tempDir("pbs-launch-");
  work = tempDir("pbs-launch-work-");
  writeFileSync(join(work, "home.mjs"), HOME_SCRIPT);
  writeFileSync(join(work, "probe.sh"), 'if [ -n "$TOKEN" ]; then echo given; fi\n');
  daemon = await startDaemon(program, data, ["--store", "memory", "--presence", "yes"]);
  assert.equal(cli(program, ["add", "TOKEN", "--value-stdin", ...at()], { input: SENTINEL }).status, 0);
});

after(async () => {
  await stopDaemon(daemon);
  for (const dir of [data, work]) if (dir) rmSync(dir, { recursive: true, force: true });
});

for (const shell of SHELLS) {
  test(`SHELLOPTS and PS4 from the caller run no code inside a granted ${shell} script`, async () => {
    const marker = join(work, `marker-${shell.replaceAll("/", "_")}`);
    const env = childEnv({ SHELLOPTS: "xtrace", BASHOPTS: "xpg_echo", PS4: `$(touch ${marker})+ ` });
    const { result } = await answered([shell, "probe.sh"], "once", { cwd: work, env });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, "given\n");
    assert.ok(!existsSync(marker), `${shell} ran the caller's PS4`);
  });
}

test("the command gets the account's home from the user database, not the caller's HOME, and no Python user site", async () => {
  const { result } = await answered([process.execPath, "home.mjs"], "once", { cwd: work, env: childEnv({ PYTHONNOUSERSITE: "" }) });
  assert.equal(result.status, 0, result.stderr);
  const printed = JSON.parse(result.stdout);
  assert.equal(printed.value, SENTINEL);
  assert.equal(printed.home, userInfo().homedir);
  assert.equal(printed.userSite, "1");
});

test("a forged HC_TERMINAL_ID on the launcher never names the session; the outermost ancestor's does", async () => {
  const launcher = `const { status } = require("node:child_process").spawnSync(process.argv[1], process.argv.slice(2),
    { stdio: "inherit", env: { ...process.env, HC_TERMINAL_ID: "forged-pbs" } }); process.exit(status);`;
  pollAsks(program, data);
  const shellRun = cliLater(process.execPath, ["-e", launcher, program, ...runArgs([process.execPath, "home.mjs"])], { cwd: work, env: childEnv({ HC_TERMINAL_ID: "outer-pbs" }) });
  const ask = await nextAsk(data);
  assert.notEqual(ask.terminal, "forged-pbs");
  if (!process.env.HC_TERMINAL_ID) assert.equal(ask.terminal, "outer-pbs");
  assert.equal(cli(program, ["answer", ask.id, "no", ...at()]).status, 0);
  assert.equal((await shellRun.done).status, EXIT.refused);
});
