import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { builtSecretProgram } from "./secrets-build.mjs";
import {
  EXIT, askLater, asksOf, cli, childEnv, filesUnder, listing, nextAsk, startDaemon, stopDaemon, tempDir,
} from "./secrets-rig.mjs";

const SENTINEL = "s3cr3t-SENTINEL-cli";
const STDIN_SENTINEL = "k3y-SENTINEL-stdin";
const NEW_SENTINEL = "n3w-SENTINEL-set";
const PASTED = "pasted-s3cr3t-value";
const SCRUBBED = ["BASH_ENV", "ENV", "NODE_OPTIONS", "PYTHONSTARTUP", "PYTHONPATH", "RUBYOPT", "RUBYLIB", "PERL5OPT", "PERL5LIB", "DYLD_FALLBACK_LIBRARY_PATH",
  "GIT_SSH_COMMAND", "NODE_PATH", "LD_PRELOAD", "ZDOTDIR", "BASH_FUNC_probe%%", "DEVELOPER_DIR", "SDKROOT", "CLASSPATH"];

const PRINT_SCRIPT = `
const names = ${JSON.stringify(SCRUBBED)};
console.log(JSON.stringify({
  value: process.env.TOKEN ?? null,
  argv: process.argv,
  kept: process.env.KEEP_ME ?? null,
  injected: names.filter((name) => name in process.env),
}));
process.exitCode = Number(process.env.EXIT_WITH ?? 0);
`;

let program;
let data;
let work;
let daemon;

const run = (args, options) => cli(program, [...args, "--data", data], options);
const runCommand = (names, command, options) => cli(program, ["run", "--data", data, "--with", names, "--", ...command], options);
const later = (names, command, options) => askLater(program, data, ["run", "--data", data, "--with", names, "--", ...command], options);
const listed = () => JSON.parse(run(["list"]).stdout).secrets;

before(async () => {
  program = await builtSecretProgram();
  data = tempDir("pbs-cli-");
  work = tempDir("pbs-work-");
  writeFileSync(join(work, "print.mjs"), PRINT_SCRIPT);
  writeFileSync(join(work, "other.mjs"), PRINT_SCRIPT);
  daemon = await startDaemon(program, data, ["--store", "memory", "--presence", "yes"]);
});

after(async () => {
  await stopDaemon(daemon);
  for (const dir of [data, work]) if (dir) rmSync(dir, { recursive: true, force: true });
});

test("add reads the value file and removes it", () => {
  const file = join(work, "value");
  writeFileSync(file, SENTINEL, { mode: 0o600 });
  const added = run(["add", "TOKEN", "--value-file", file]);
  assert.equal(added.status, 0, added.stderr);
  assert.equal(added.stdout, "");
  assert.ok(!existsSync(file));
  assert.ok(!existsSync(join(data, "secrets", "incoming")));
  assert.deepEqual(listed().map((row) => row.name), ["TOKEN"]);
});

test("add keeps the value file when the issuer refuses", () => {
  const file = join(work, "again");
  writeFileSync(file, NEW_SENTINEL, { mode: 0o600 });
  const again = run(["add", "TOKEN", "--value-file", file]);
  assert.equal(again.status, EXIT.refused);
  assert.ok(existsSync(file));
  rmSync(file);
});

test("add with --value-stdin takes the value from a pipe, without its last newline", () => {
  const added = run(["add", "KEY", "--value-stdin", "--projects", "alpha,beta"], { input: `${STDIN_SENTINEL}\n` });
  assert.equal(added.status, 0, added.stderr);
  const shown = run(["show", "KEY", "--pipe"]);
  assert.equal(shown.stdout, `${STDIN_SENTINEL}\n`);
  assert.deepEqual(listed().find((row) => row.name === "KEY").projects, ["alpha", "beta"]);
});

test("show prints only the value", () => {
  const shown = run(["show", "TOKEN", "--pipe"]);
  assert.equal(shown.status, 0, shown.stderr);
  assert.equal(shown.stdout, `${SENTINEL}\n`);
  assert.equal(shown.stderr, "");
});

test("show will not write a value into a pipe without --pipe", () => {
  const shown = run(["show", "TOKEN"]);
  assert.equal(shown.status, EXIT.usage);
  assert.equal(shown.stdout, "");
  assert.ok(!shown.stderr.includes(SENTINEL));
});

test("list never prints a value", () => {
  const listedRun = run(["list"]);
  assert.equal(listedRun.status, 0, listedRun.stderr);
  assert.ok(!listedRun.stdout.includes(SENTINEL));
  assert.ok(!listedRun.stdout.includes(STDIN_SENTINEL));
  assert.equal(JSON.parse(listedRun.stdout).ok, true);
});

test("run gives the variable to the command and not to argv, without code-loading variables", async () => {
  const env = childEnv({ KEEP_ME: "kept", ...Object.fromEntries(SCRUBBED.map((name) => [name, ""])) });
  env.NODE_OPTIONS = "--no-deprecation";
  const pending = later("TOKEN", ["node", "print.mjs", "plain-arg"], { cwd: work, env });
  const ask = await nextAsk(data);
  assert.deepEqual(ask.names, ["TOKEN"]);
  assert.equal(ask.file, join(work, "print.mjs"));
  assert.ok(!JSON.stringify(ask).includes(SENTINEL));
  const answered = run(["answer", ask.id, "always"]);
  assert.equal(answered.status, 0, answered.stderr);
  const result = await pending.done;
  assert.equal(result.status, 0, result.stderr);
  const printed = JSON.parse(result.stdout);
  assert.equal(printed.value, SENTINEL);
  assert.deepEqual(printed.argv.slice(1), [join(work, "print.mjs"), "plain-arg"]);
  assert.ok(!printed.argv.join(" ").includes(SENTINEL));
  assert.equal(printed.kept, "kept");
  assert.deepEqual(printed.injected, []);
  assert.deepEqual(listing(asksOf(data)), []);
});

test("a granted script runs again without asking, the command's own exit code passes through", () => {
  const again = runCommand("TOKEN", ["node", "print.mjs"], { cwd: work });
  assert.equal(again.status, 0, again.stderr);
  assert.equal(JSON.parse(again.stdout).value, SENTINEL);
  const failing = runCommand("TOKEN", ["node", "print.mjs"], { cwd: work, env: childEnv({ EXIT_WITH: "3" }) });
  assert.equal(failing.status, 3, failing.stderr);
  assert.deepEqual(listing(asksOf(data)), []);
  const grant = listed().find((row) => row.name === "TOKEN").grants;
  assert.equal(grant.length, 1);
  assert.equal(grant[0].file, join(work, "print.mjs"));
});

test("answer once lets run proceed and leaves no grant; no refuses", async () => {
  const first = later("TOKEN", ["node", "other.mjs"], { cwd: work });
  const ask = await nextAsk(data);
  assert.equal(run(["answer", ask.id, "once"]).status, 0);
  const given = await first.done;
  assert.equal(given.status, 0, given.stderr);
  assert.equal(JSON.parse(given.stdout).value, SENTINEL);
  assert.equal(listed().find((row) => row.name === "TOKEN").grants.length, 1);
  const second = later("TOKEN", ["node", "other.mjs"], { cwd: work });
  const askAgain = await nextAsk(data);
  assert.equal(run(["answer", askAgain.id, "no"]).status, 0);
  const refused = await second.done;
  assert.equal(refused.status, EXIT.refused);
  assert.equal(refused.stdout, "");
  assert.equal(refused.stderr, "patchbay-secret: TOKEN: denied\n");
});

test("asks lists a pending ask from the issuer itself, and an answered one is gone", async () => {
  const pending = later("TOKEN", ["node", "other.mjs"], { cwd: work });
  const ask = await nextAsk(data);
  const listedAsks = run(["asks"]);
  assert.equal(listedAsks.status, 0, listedAsks.stderr);
  assert.ok(!listedAsks.stdout.includes(SENTINEL));
  const reply = JSON.parse(listedAsks.stdout);
  assert.equal(reply.ok, true);
  assert.equal(reply.asks.length, 1);
  const [waiting] = reply.asks;
  assert.equal(waiting.id, ask.id);
  assert.deepEqual(waiting.names, ["TOKEN"]);
  assert.equal(waiting.command, "node other.mjs");
  assert.equal(waiting.allowAlways, true);
  assert.equal(run(["answer", ask.id, "no"]).status, 0);
  assert.equal((await pending.done).status, EXIT.refused);
  assert.deepEqual(JSON.parse(run(["asks"]).stdout).asks, []);
});

test("a granted shebang script is asked again when another node comes first on PATH", async () => {
  const tool = join(work, "tool.mjs");
  writeFileSync(tool, '#!/usr/bin/env node\nconsole.log(process.env.TOKEN ?? "none");\n', { mode: 0o755 });
  const first = later("TOKEN", ["./tool.mjs"], { cwd: work });
  const ask = await nextAsk(data);
  assert.equal(ask.file, tool);
  assert.equal(run(["answer", ask.id, "always"]).status, 0);
  const given = await first.done;
  assert.equal(given.stdout, `${SENTINEL}\n`, given.stderr);
  assert.equal(runCommand("TOKEN", ["./tool.mjs"], { cwd: work }).stdout, `${SENTINEL}\n`);
  const fakeDir = join(work, "fake");
  mkdirSync(fakeDir, { recursive: true });
  copyFileSync("/bin/echo", join(fakeDir, "node"));
  const env = childEnv({ PATH: `${fakeDir}:${childEnv().PATH}` });
  const spoofed = later("TOKEN", ["./tool.mjs"], { cwd: work, env });
  const askAgain = await nextAsk(data);
  assert.equal(askAgain.changed, true);
  assert.equal(run(["answer", askAgain.id, "no"]).status, 0);
  const refused = await spoofed.done;
  assert.equal(refused.status, EXIT.refused);
  assert.ok(!refused.stdout.includes(SENTINEL));
});

test("run with a refused secret exits 77 and names it on stderr", () => {
  const unknown = runCommand("NOPE", ["node", "print.mjs"], { cwd: work });
  assert.equal(unknown.status, EXIT.refused);
  assert.equal(unknown.stdout, "");
  assert.equal(unknown.stderr, "patchbay-secret: NOPE: unknown\n");
  const pasted = runCommand(PASTED, ["node", "print.mjs"], { cwd: work });
  assert.equal(pasted.status, EXIT.refused);
  assert.ok(!pasted.stderr.includes(PASTED), pasted.stderr);
  assert.equal(pasted.stderr, "patchbay-secret: unknown\n");
  const elsewhere = runCommand("KEY", ["node", "print.mjs"], { cwd: work });
  assert.equal(elsewhere.status, EXIT.refused);
  assert.equal(elsewhere.stderr, "patchbay-secret: KEY: out-of-scope\n");
  assert.deepEqual(listing(asksOf(data)), []);
});

test("run refuses a variable that changes how the command loads its code", () => {
  for (const name of ["NODE_OPTIONS", "DYLD_INSERT_LIBRARIES", "PATH", "TOKEN,BASH_ENV", "GIT_SSH_COMMAND", "JAVA_TOOL_OPTIONS", "HOME", "SHELLOPTS", "GIT_CONFIG_KEY_0"]) {
    const refused = runCommand(name, ["node", "print.mjs"], { cwd: work });
    assert.equal(refused.status, EXIT.usage, name);
    assert.equal(refused.stdout, "", name);
  }
  assert.deepEqual(listing(asksOf(data)), []);
});

test("run of a missing command exits 127 and asks nothing", () => {
  const missing = runCommand("TOKEN", ["no-such-command-pbs"], { cwd: work });
  assert.equal(missing.status, EXIT.notFound);
  assert.equal(missing.stderr, "patchbay-secret: no-such-command-pbs: command not found\n");
  assert.deepEqual(listing(asksOf(data)), []);
});

test("run with no daemon exits 69", () => {
  const empty = tempDir("pbs-none-");
  mkdirSync(join(empty, "secrets"), { recursive: true, mode: 0o700 });
  try {
    const result = cli(program, ["run", "--data", empty, "--with", "TOKEN", "--", "node", "print.mjs"], { cwd: work });
    assert.equal(result.status, EXIT.unavailable);
    assert.equal(result.stdout, "");
    const added = cli(program, ["add", "X", "--value-stdin", "--data", empty], { input: SENTINEL });
    assert.equal(added.status, EXIT.unavailable);
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
});

test("a value too long for one request is refused before anything is sent", () => {
  const long = run(["add", "LONG", "--value-stdin"], { input: "v".repeat(64 * 1024) });
  assert.equal(long.status, EXIT.usage);
  assert.match(long.stderr, /too long/);
  assert.ok(!listed().some((row) => row.name === "LONG"));
});

test("bad usage exits 64 and never echoes what looks like a value", () => {
  const cases = [
    ["add", PASTED, "--value-stdin"],
    ["add", "TOKEN"],
    ["show"],
    ["answer", "id", "maybe"],
    ["list", `--${PASTED}`],
    ["run", "--with", "TOKEN"],
  ];
  for (const args of cases) {
    const result = run(args, { input: SENTINEL });
    assert.equal(result.status, EXIT.usage, args.join(" "));
    assert.ok(!result.stderr.includes(PASTED), result.stderr);
    assert.ok(!result.stderr.includes(SENTINEL), result.stderr);
  }
});

test("set keeps the grants; projects, revoke and remove change the store", () => {
  const file = join(work, "new-value");
  writeFileSync(file, NEW_SENTINEL, { mode: 0o600 });
  const grantsBefore = listed().find((row) => row.name === "TOKEN").grants;
  assert.ok(grantsBefore.length > 0);
  assert.equal(run(["set", "TOKEN", "--value-file", file]).status, 0);
  assert.ok(!existsSync(file));
  assert.equal(run(["show", "TOKEN", "--pipe"]).stdout, `${NEW_SENTINEL}\n`);
  assert.deepEqual(listed().find((row) => row.name === "TOKEN").grants, grantsBefore);
  assert.equal(run(["projects", "TOKEN", "alpha"]).status, 0);
  assert.deepEqual(listed().find((row) => row.name === "TOKEN").projects, ["alpha"]);
  const revoked = run(["revoke", "no-such-grant"]);
  assert.equal(revoked.status, EXIT.refused);
  assert.equal(revoked.stderr, "patchbay-secret: unknown\n");
  assert.equal(run(["remove", "KEY"]).status, 0);
  assert.deepEqual(listed().map((row) => row.name), ["TOKEN"]);
  const again = run(["remove", "KEY"]);
  assert.equal(again.status, EXIT.refused);
  assert.equal(again.stderr, "patchbay-secret: KEY: unknown\n");
});

test("a refused management step names the secret and its reason on stderr", async () => {
  const missing = run(["set", "MISSING", "--value-stdin"], { input: NEW_SENTINEL });
  assert.equal(missing.status, EXIT.refused);
  assert.equal(missing.stderr, "patchbay-secret: MISSING: unknown\n");
  const taken = run(["add", "TOKEN", "--value-stdin"], { input: NEW_SENTINEL });
  assert.equal(taken.status, EXIT.refused);
  assert.equal(taken.stderr, "patchbay-secret: TOKEN: exists\n");
  const place = tempDir("pbs-cli-no-");
  const refusing = await startDaemon(program, place, ["--store", "memory", "--presence", "no"]);
  try {
    const cancelled = cli(program, ["add", "NEW", "--value-stdin", "--data", place], { input: NEW_SENTINEL });
    assert.equal(cancelled.status, EXIT.refused);
    assert.equal(cancelled.stderr, "patchbay-secret: NEW: cancelled\n");
  } finally {
    await stopDaemon(refusing);
    rmSync(place, { recursive: true, force: true });
  }
});

test("journal prints the lines as JSON and no value", () => {
  const journal = run(["journal", "--limit", "50"]);
  assert.equal(journal.status, 0, journal.stderr);
  const reply = JSON.parse(journal.stdout);
  assert.equal(reply.ok, true);
  assert.ok(reply.lines.some((line) => line.result === "given" && line.name === "TOKEN"));
  assert.ok(reply.lines.some((line) => line.result === "denied" && line.reason === "denied"));
  for (const value of [SENTINEL, STDIN_SENTINEL, NEW_SENTINEL]) assert.ok(!journal.stdout.includes(value));
});

test("a sentinel value is in no file under the data folder afterwards", () => {
  for (const file of filesUnder(data)) {
    const text = readFileSync(file, "utf8");
    for (const value of [SENTINEL, STDIN_SENTINEL, NEW_SENTINEL]) assert.ok(!text.includes(value), file);
  }
  assert.deepEqual(listing(asksOf(data)), []);
  assert.equal(daemon.output(), "");
});

test("an empty project list opens a secret to every project, as the settings page's «Open» does", () => {
  const added = run(["add", "WIDE", "--value-stdin", "--projects", "alpha,beta"], { input: NEW_SENTINEL });
  assert.equal(added.status, 0, added.stderr);
  assert.deepEqual(listed().find((row) => row.name === "WIDE").projects, ["alpha", "beta"]);
  const widened = run(["projects", "WIDE", ""]);
  assert.equal(widened.status, 0, widened.stderr);
  assert.deepEqual(listed().find((row) => row.name === "WIDE").projects, []);
  assert.equal(run(["remove", "WIDE"]).status, 0);
});
