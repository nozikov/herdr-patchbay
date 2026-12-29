import "./stubs/hooks.mjs";
import { test, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import fsp from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { H, resetHost } from "./stubs/ui.mjs";

const io = await import("../io/secrets.js");
const { secretBin, secretsList, secretsJournal, secretAdd, secretSet, secretShow, secretRemove, secretProjects, grantRevoke,
  sweepValueFiles, secretCalls, varsList, varAdd, varSet, varRemove } = io;
const barrel = await import("../io.js");

const NAME = "DB_PASSWORD";
const VALUE = "s3cr3t value\twith \"quotes\" $HOME `id`\n";
const GRANT = "0F8E2A4C-1B3D-4E5F-8A9B-0C1D2E3F4A5B";
const VALUE_FILE = /^value-[0-9a-f]{32}\.tmp$/;
const TOUCH_ID_MS = 130000;
const PLAIN_MS = 15000;

let dir;
let secretsDir;
const done = (stdout = "", code = 0, stderr = "") => ({ code, stdout, stderr });
const real = (command, args) => {
  const r = spawnSync(command, args, { encoding: "utf8" });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
};
const isMake = (command, args) => command === "sh" && args[1].includes("umask 077");
const isRun = (command, args) => command === "sh" && !args[1].includes("umask 077");
const programExecs = () => H.execs.filter(([c]) => c === secretBin());
const shExecs = () => H.execs.filter(([c]) => c === "sh");
const valueFiles = () => (existsSync(secretsDir) ? readdirSync(secretsDir).filter((n) => VALUE_FILE.test(n)) : []);

function host(onProgram, onRun = () => done()) {
  const seen = [];
  resetHost({ appHome: dir, home: dir, exec: async (command, args, options) => {
    seen.push({ command, args, options });
    if (isMake(command, args) || command === "rm") return real(command, args);
    if (isRun(command, args)) return onRun(args, options);
    return onProgram(args, options);
  } });
  return seen;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "pb-secrets-io-"));
  secretsDir = join(dir, "data", "patchbay", "secrets");
  resetHost({ appHome: dir, home: dir });
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

test("the list is one direct exec of the program with a 15 s timeout, longer than the program's own 10 s wait, and comes back parsed", async () => {
  const seen = host(() => done(JSON.stringify({ ok: true, secrets: [{ name: "B_KEY" }, { name: "A_KEY", projects: ["patrons"] }] })));
  const r = await secretsList();
  assert.deepEqual(r.secrets.map((s) => s.name), ["A_KEY", "B_KEY"]);
  assert.deepEqual(seen.map(({ command, args, options }) => [command, args, options.timeout]), [[secretBin(), ["list"], PLAIN_MS]]);
});

test("a list the issuer cannot give is a failure key: not running, unreadable output, a rejected exec", async () => {
  host(() => done("", 69, "patchbay-secret: the issuer is not running\n"));
  assert.deepEqual(await secretsList(), { error: "notRunning" });
  host(() => done("not json"));
  assert.deepEqual(await secretsList(), { error: "failed" });
  host(() => Promise.reject(new Error("no such program")));
  assert.deepEqual(await secretsList(), { error: "failed" });
});

test("the journal asks for 500 lines unless told otherwise, and a limit that is not a whole number falls back to 500", async () => {
  const seen = host(() => done(JSON.stringify({ ok: true, lines: [{ at: 1, name: NAME, result: "given" }] })));
  const r = await secretsJournal();
  assert.equal(r.lines.length, 1);
  await secretsJournal(20);
  await secretsJournal(-3);
  await secretsJournal("9; rm");
  assert.deepEqual(seen.map(({ args, options }) => [args, options.timeout]), [
    [["journal", "--limit", "500"], PLAIN_MS], [["journal", "--limit", "20"], PLAIN_MS],
    [["journal", "--limit", "500"], PLAIN_MS], [["journal", "--limit", "500"], PLAIN_MS],
  ]);
  host(() => done("", 77, `patchbay-secret: ${NAME}: store\n`));
  assert.deepEqual(await secretsJournal(), { error: "store" });
});

test("show runs the program itself (never through a shell), waits for Touch ID and strips exactly one trailing newline", async () => {
  const seen = host(() => done("line one\n\n"));
  assert.deepEqual(await secretShow(NAME, "ru"), { value: "line one\n" });
  assert.deepEqual(seen.map(({ command, args, options }) => [command, args, options.timeout]),
    [[secretBin(), ["show", NAME, "--pipe", "--lang", "ru"], TOUCH_ID_MS]]);
  host(() => done("no newline"));
  assert.deepEqual(await secretShow(NAME, "en"), { value: "no newline" });
  host(() => done("", 77, `patchbay-secret: ${NAME}: cancelled\n`));
  assert.deepEqual(await secretShow(NAME, "en"), { error: "cancelled" });
  assert.deepEqual(shExecs(), []);
});

test("remove, projects and revoke run the program directly with their exact arguments and timeouts", async () => {
  const seen = host(() => done());
  assert.deepEqual(await secretRemove(NAME, "en"), { ok: true });
  assert.deepEqual(await secretProjects(NAME, ["patrons", "prints-gateway"], "ru"), { ok: true });
  assert.deepEqual(await secretProjects(NAME, [], "en"), { ok: true });
  assert.deepEqual(await grantRevoke(GRANT), { ok: true });
  assert.deepEqual(seen.map(({ command, args, options }) => [command, args, options.timeout]), [
    [secretBin(), ["remove", NAME, "--lang", "en"], TOUCH_ID_MS],
    [secretBin(), ["projects", NAME, "patrons,prints-gateway", "--lang", "ru"], TOUCH_ID_MS],
    [secretBin(), ["projects", NAME, "", "--lang", "en"], TOUCH_ID_MS],
    [secretBin(), ["revoke", GRANT], PLAIN_MS],
  ]);
});

test("exit codes become failure keys: 77 with a reason, 69 with the issuer's problem, 64 and others as failed", async () => {
  host(() => done("", 77, `patchbay-secret: ${NAME}: unknown\n`));
  assert.deepEqual(await secretRemove(NAME, "en"), { error: "unknown" });
  host(() => done("", 69, "patchbay-secret: the issuer runs in test mode\n"));
  assert.deepEqual(await secretProjects(NAME, ["patrons"], "en"), { error: "testMode" });
  host(() => done("", 64, "patchbay-secret: wrong number of arguments\n"));
  assert.deepEqual(await grantRevoke(GRANT), { error: "failed" });
  host(() => Promise.reject(new Error("timed out")));
  assert.deepEqual(await secretRemove(NAME, "en"), { error: "failed" });
});

test("anything the program could read as an option or a second project is refused as invalid before any call", async () => {
  host(() => done());
  const refused = [
    secretShow("--pipe", "en"), secretShow("lower", "en"), secretRemove("-RF", "en"), secretAdd("A B", "v", [], "en"),
    secretSet(NAME, "", "en"), secretSet(NAME, 42, "en"), secretAdd(NAME, "v", ["a,b"], "en"), secretAdd(NAME, "v", ["--data"], "en"),
    secretProjects(NAME, ["-x"], "en"), secretProjects(NAME, [""], "en"), secretProjects(NAME, ["a b"], "en"),
    secretProjects(NAME, ["x".repeat(65)], "en"), secretProjects(NAME, "patrons", "en"), grantRevoke("--data"), grantRevoke("abc"),
  ];
  for (const r of await Promise.all(refused)) assert.deepEqual(r, { error: "invalid" });
  assert.deepEqual(H.execs, []);
});

test("project ids are the config's slugs, letters of any script included", async () => {
  const seen = host(() => done());
  assert.deepEqual(await secretProjects(NAME, ["абонемент", "patrons.v2_x"], "en"), { ok: true });
  assert.equal(seen[0].args[2], "абонемент,patrons.v2_x");
});

function capturingRun(code) {
  const at = {};
  const onRun = (args, options) => {
    const file = args[3];
    at.mode = statSync(file).mode & 0o777;
    at.content = readFileSync(file, "utf8");
    at.args = args;
    at.timeout = options.timeout;
    return done("", code, code === 77 ? `patchbay-secret: ${NAME}: cancelled\n` : "");
  };
  return { at, onRun };
}

test("add hands the value over in a private file: created 0600 before it holds anything, the value exactly, stdin of the program", async () => {
  const { at, onRun } = capturingRun(0);
  host(() => done(), onRun);
  assert.deepEqual(await secretAdd(NAME, VALUE, ["patrons", "prints-gateway"], "ru"), { ok: true });
  assert.equal(at.mode, 0o600);
  assert.equal(at.content, VALUE);
  assert.equal(at.timeout, TOUCH_ID_MS);
  const [make, run] = shExecs();
  assert.match(make[1][1], /umask 077/);
  assert.equal(make[1][3], at.args[3]);
  assert.match(at.args[3].slice(secretsDir.length + 1), VALUE_FILE);
  assert.ok(at.args[3].startsWith(`${secretsDir}/`));
  assert.deepEqual(run[1].slice(3), [at.args[3], secretBin(), "add", NAME, "--value-stdin", "--lang", "ru", "--projects", "patrons,prints-gateway"]);
  assert.ok(!run[1][1].includes(NAME) && !run[1][1].includes(secretBin()), "the script text names nothing: all of it is positional");
  assert.deepEqual(valueFiles(), []);
});

test("no exec ever carries the value in its arguments", async () => {
  host(() => done(), () => done());
  await secretAdd(NAME, VALUE, [], "en");
  await secretSet(NAME, VALUE, "en");
  for (const [, args] of H.execs) assert.ok(!args.some((a) => a.includes("s3cr3t")), JSON.stringify(args));
});

test("add without projects leaves --projects out; set sends the value the same way", async () => {
  host(() => done(), () => done());
  await secretAdd(NAME, "v", [], "en");
  await secretSet(NAME, "v", "ru");
  const runs = shExecs().filter(([c, a]) => isRun(c, a)).map(([, a]) => a.slice(4));
  assert.deepEqual(runs, [
    [secretBin(), "add", NAME, "--value-stdin", "--lang", "en"],
    [secretBin(), "set", NAME, "--value-stdin", "--lang", "ru"],
  ]);
});

test("the value file is gone after a refusal (exit 77) and after a rejected exec, and the refusal keeps its key", async () => {
  const { onRun } = capturingRun(77);
  host(() => done(), onRun);
  assert.deepEqual(await secretSet(NAME, VALUE, "en"), { error: "cancelled" });
  assert.deepEqual(valueFiles(), []);
  host(() => done(), () => Promise.reject(new Error("timed out")));
  assert.deepEqual(await secretAdd(NAME, VALUE, [], "en"), { error: "failed" });
  assert.deepEqual(valueFiles(), []);
});

test("a private file that cannot be made stops the call before the program runs", async () => {
  resetHost({ appHome: dir, home: dir, exec: async () => done("", 1) });
  assert.deepEqual(await secretAdd(NAME, VALUE, [], "en"), { error: "failed" });
  assert.deepEqual(H.execs.filter(([c, a]) => isRun(c, a)), []);
  assert.deepEqual(programExecs(), []);
});

function fakeProgram(code) {
  const program = secretBin();
  mkdirSync(join(program, ".."), { recursive: true });
  const seen = join(dir, "seen");
  writeFileSync(program, `#!/bin/sh\nls "${secretsDir}" > "${seen}.ls"\nprintf '%s\\n' "$@" > "${seen}.args"\ncat > "${seen}.stdin"\necho "patchbay-secret: $2: cancelled" >&2\nexit ${code}\n`);
  chmodSync(program, 0o700);
  return seen;
}

test("the real script opens and removes the value file before the program starts: nothing waits on disk through Touch ID; stdin and the exit status pass through", async () => {
  const seen = fakeProgram(77);
  let leftAfterScript = null;
  resetHost({ appHome: dir, home: dir, exec: async (command, args) => {
    const r = real(command, args);
    if (isRun(command, args)) leftAfterScript = existsSync(args[3]);
    return r;
  } });
  assert.deepEqual(await secretAdd(NAME, VALUE, ["patrons"], "en"), { error: "cancelled" });
  assert.equal(readFileSync(`${seen}.stdin`, "utf8"), VALUE);
  assert.equal(readFileSync(`${seen}.args`, "utf8"), `add\n${NAME}\n--value-stdin\n--lang\nen\n--projects\npatrons\n`);
  assert.equal(leftAfterScript, false);
  assert.deepEqual(readFileSync(`${seen}.ls`, "utf8").split("\n").filter((n) => n.startsWith("value-")), []);
});

test("a symlink at the value file's path stops the script with 70 before the program starts, and the call fails", async () => {
  const seen = fakeProgram(0);
  const elsewhere = join(dir, "elsewhere");
  writeFileSync(elsewhere, "other");
  let code = null;
  resetHost({ appHome: dir, home: dir, exec: async (command, args) => {
    if (isRun(command, args)) { unlinkSync(args[3]); symlinkSync(elsewhere, args[3]); }
    const r = real(command, args);
    if (isRun(command, args)) code = r.code;
    return r;
  } });
  assert.deepEqual(await secretSet(NAME, VALUE, "en"), { error: "failed" });
  assert.equal(code, 70);
  assert.equal(existsSync(`${seen}.args`), false, "the program never started");
  assert.deepEqual(valueFiles(), []);
});

test("a value is checked as the program will store it: empty after one trailing newline and one return, or over 16 KiB of UTF-8, is invalid", async () => {
  host(() => done(), () => done());
  for (const value of ["\n", "\r\n", "\r", "x".repeat(16385), "\u044f".repeat(8193), `${"x".repeat(16381)}\u{1F511}`]) {
    assert.deepEqual(await secretSet(NAME, value, "en"), { error: "invalid" }, JSON.stringify(value.slice(0, 4)));
  }
  assert.deepEqual(H.execs, []);
  assert.deepEqual(await secretSet(NAME, `${"x".repeat(16384)}\r\n`, "en"), { ok: true });
  assert.deepEqual(await secretSet(NAME, "\u044f".repeat(8192), "en"), { ok: true });
  assert.deepEqual(await secretSet(NAME, `${"x".repeat(16380)}\u{1F511}`, "en"), { ok: true });
  assert.deepEqual(await secretSet(NAME, "\n\n", "en"), { ok: true });
});

test("when unlink fails the rm backup still removes the value file", async () => {
  const unlink = mock.method(fsp, "unlink", async () => { throw new Error("EPERM"); });
  syncBuiltinESMExports();
  try {
    let file = null;
    host(() => done(), (args) => { file = args[3]; return done("", 77, `patchbay-secret: ${NAME}: cancelled\n`); });
    assert.deepEqual(await secretSet(NAME, VALUE, "en"), { error: "cancelled" });
    assert.ok(unlink.mock.callCount() > 0);
    assert.equal(existsSync(file), false);
    assert.ok(H.execs.some(([c, a]) => c === "rm" && a[1] === file));
  } finally {
    unlink.mock.restore();
    syncBuiltinESMExports();
  }
});

test("sweeping removes only stale value files of the exact name pattern and never throws", async () => {
  mkdirSync(secretsDir, { recursive: true });
  const keep = ["issuer.sock.txt", "journal.jsonl", "value-abc.tmp", `value-${"A".repeat(32)}.tmp`, `value-${"a".repeat(32)}.tmp.bak`, `xvalue-${"a".repeat(32)}.tmp`];
  const stale = [`value-${"0".repeat(32)}.tmp`, `value-${"9f".repeat(16)}.tmp`];
  for (const name of [...keep, ...stale]) writeFileSync(join(secretsDir, name), "x");
  resetHost({ appHome: dir, home: dir });
  await sweepValueFiles();
  assert.deepEqual(readdirSync(secretsDir).sort(), [...keep].sort());
  rmSync(secretsDir, { recursive: true });
  await sweepValueFiles();
});

test("the settings calls bind the mod's language, ru or en only, and keep the brief's names", async () => {
  let lang = "ru";
  const calls = secretCalls(() => lang);
  const seen = host(() => done("v\n"));
  await calls.secretShow(NAME);
  lang = "de";
  await calls.secretRemove(NAME);
  assert.deepEqual(seen.map(({ args }) => args.at(-1)), ["ru", "en"]);
  for (const k of ["secretsList", "secretsJournal", "secretAdd", "secretSet", "secretShow", "secretRemove", "secretProjects", "grantRevoke", "sweepValueFiles", "hasIssuer",
    "varsList", "varAdd", "varSet", "varRemove"]) {
    assert.equal(typeof calls[k], "function", k);
  }
  assert.equal(barrel.secretCalls, secretCalls);
});

test("the module loaded by the whole sidebar imports no host module the host never gave: no crypto, no buffer", () => {
  const source = readFileSync(new URL("../io/secrets.js", import.meta.url), "utf8");
  assert.doesNotMatch(source, /from\s+["'](node:)?(crypto|buffer)["']/);
});

const VARS_LINE = JSON.stringify({ ok: true, variables: [{ at: 7, name: "JIRA_URL", value: "https://jira.example" }] });
const OFF_LINE = JSON.stringify({ off: true, ok: true, variables: [] });

test("varsList runs vars with a 15 s timeout", async () => {
  const seen = host(() => done(VARS_LINE));
  assert.deepEqual(await varsList(), { vars: [{ name: "JIRA_URL", value: "https://jira.example", changedAt: 7 }], off: false });
  assert.deepEqual(seen.map(({ command, args, options }) => [command, args, options.timeout]), [[secretBin(), ["vars"], PLAIN_MS]]);
});

test("varsList reads the reply line when vars exits 77 because the list is off, and is a failure key otherwise", async () => {
  host(() => done(`${OFF_LINE}\n`, 77, "patchbay-secret: variables are switched off: the store was changed from outside\n"));
  assert.deepEqual(await varsList(), { vars: [], off: true });
  host(() => done(`${JSON.stringify({ ok: false, reason: "store" })}\n`, 77, ""));
  assert.deepEqual(await varsList(), { error: "failed" });
  host(() => done(VARS_LINE, 77, ""));
  assert.deepEqual(await varsList(), { error: "failed" });
  host(() => done("", 69, "patchbay-secret: the issuer is not running\n"));
  assert.deepEqual(await varsList(), { error: "notRunning" });
  host(() => done("not json"));
  assert.deepEqual(await varsList(), { error: "failed" });
  host(() => Promise.reject(new Error("no such program")));
  assert.deepEqual(await varsList(), { error: "failed" });
});

test("varAdd and varSet send the value through a value file and --value-stdin, never on argv, and remove the file", async () => {
  const value = "jdbc:oracle:thin:@//db:1521/X?a='1'&b=$HOME `id`";
  for (const [call, op] of [[varAdd, "var-add"], [varSet, "var-set"]]) {
    let sent = null;
    let file = null;
    const seen = host(() => done(), (args) => { file = args[3]; sent = readFileSync(file, "utf8"); return done(); });
    assert.deepEqual(await call("JIRA_URL", value, "ru"), { ok: true });
    assert.equal(sent, value);
    const run = seen.find(({ command, args }) => isRun(command, args));
    assert.deepEqual(run.args.slice(4), [secretBin(), op, "JIRA_URL", "--value-stdin", "--lang", "ru"]);
    assert.equal(run.options.timeout, TOUCH_ID_MS);
    assert.ok(!seen.some(({ args }) => args.includes(value)), "the value is on no argv");
    assert.equal(existsSync(file), false);
  }
  host(() => done(), () => done("", 77, "patchbay-secret: JIRA_URL: no-secret\n"));
  assert.deepEqual(await varAdd("JIRA_URL", "x", "en"), { error: "noSecret" });
  assert.deepEqual(valueFiles(), []);
});

test("varRemove runs var-remove with --lang", async () => {
  const seen = host(() => done());
  assert.deepEqual(await varRemove("JIRA_URL", "en"), { ok: true });
  assert.deepEqual(seen.map(({ command, args, options }) => [command, args, options.timeout]), [[secretBin(), ["var-remove", "JIRA_URL", "--lang", "en"], TOUCH_ID_MS]]);
  host(() => done("", 77, "patchbay-secret: JIRA_URL: off\n"));
  assert.deepEqual(await varRemove("JIRA_URL", "en"), { error: "off" });
});

test("a bad name or a multi-line value never runs the program", async () => {
  host(() => done(), () => done());
  assert.deepEqual(await varAdd("bad-name", "x", "en"), { error: "invalid" });
  assert.deepEqual(await varSet("JIRA_URL", "a\nb", "en"), { error: "invalid" });
  assert.deepEqual(await varAdd("JIRA_URL", "", "en"), { error: "invalid" });
  assert.deepEqual(await varAdd("JIRA_URL", "x".repeat(16385), "en"), { error: "invalid" });
  assert.deepEqual(await varRemove("1X", "en"), { error: "invalid" });
  assert.deepEqual(H.execs, []);
});
