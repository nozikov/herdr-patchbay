import { test, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, existsSync, copyFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const cli = join(dirname(fileURLToPath(import.meta.url)), "..", "bin", "patchbay-idea");
const home = mkdtempSync(join(tmpdir(), "pb-idea-"));
const inbox = join(home, "data", "patchbay", "ideas-inbox");
after(() => rmSync(home, { recursive: true }));

const run = (args, { input, env = {} } = {}) => spawnSync(process.execPath, [cli, ...args], {
  input, encoding: "utf8", cwd: tmpdir(),
  env: { PATH: process.env.PATH, HERDR_APP_HOME: home, ...env } });
const files = () => (existsSync(inbox) ? readdirSync(inbox) : []);

test("empty title: usage on stderr, exit 2, no file", () => {
  const r = run(["  "]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /usage/);
  assert.equal(run([]).status, 2);
  assert.deepEqual(files(), []);
});

test("one file with the fields; saved line; no .tmp left", () => {
  const r = run(["Try X", "because Y"], { env: { CLAUDE_CODE_SESSION_ID: "s-1", HC_TERMINAL_ID: "t-9" }, input: "ignored" });
  assert.equal(r.status, 0);
  assert.equal(r.stdout, "saved: Try X\n");
  const names = files();
  assert.equal(names.length, 1);
  assert.match(names[0], /^\d+-\d+-[0-9a-f]+\.json$/);
  const j = JSON.parse(readFileSync(join(inbox, names[0]), "utf8"));
  assert.equal(j.title, "Try X");
  assert.equal(j.body, "because Y");
  assert.equal(j.session, "s-1");
  assert.equal(j.terminal, "t-9");
  assert.ok(j.cwd && Number.isFinite(j.at));
});

test("two quick calls give two files; without the env the ids are null", () => {
  const before = files().length;
  run(["a", "x"]);
  run(["b", "y"]);
  assert.equal(files().length, before + 2);
  const last = files().sort().at(-1);
  const j = JSON.parse(readFileSync(join(inbox, last), "utf8"));
  assert.equal(j.session, null);
  assert.equal(j.terminal, null);
});

test("no body argument: stdin is the body", () => {
  const r = run(["From pipe"], { input: "line 1\nline 2\n" });
  assert.equal(r.status, 0);
  const found = files().map((n) => JSON.parse(readFileSync(join(inbox, n), "utf8"))).find((j) => j.title === "From pipe");
  assert.equal(found.body, "line 1\nline 2\n");
});

test("help and an unknown flag never become an idea", () => {
  const before = files().length;
  const help = run(["--help"]);
  assert.deepEqual([help.status, help.stderr], [0, ""]);
  assert.match(help.stdout, /^usage: patchbay-idea --project/);
  for (const args of [["--hlp"], ["-x", "a"], ["a", "--force"], ["--project=backend", "a"], ["--project"], ["--project", "--help2", "a"], ["a", "b", "c"]]) {
    const r = run(args);
    assert.equal(r.status, 2, args.join(" "));
    assert.match(r.stderr, /^patchbay-idea: (unknown option|--project needs a value|give the title)/);
  }
  assert.equal(files().length, before);
});

test("a title that only begins with a dash is a title", () => {
  assert.equal(run(["--help is not shown", "x"]).stdout, "saved: --help is not shown\n");
});

test("without --project a text that is too long is saved and the cut is said", () => {
  const r = run(["Long", "x".repeat(4100)]);
  assert.deepEqual([r.status, r.stdout, r.stderr], [0, "saved: Long\n", "patchbay-idea: the text has 4100 characters; at most 4000, the rest is cut off\n"]);
});

test("with --project a text that is too long is refused before Patchbay is asked", () => {
  const before = files().length;
  const r = run(["--project", "backend", "Long", "x".repeat(4100)]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /the text has 4100 characters; at most 4000/);
  assert.match(run(["--project", "backend", "x".repeat(121), ""]).stderr, /the title has 121 characters; at most 120/);
  assert.equal(files().length, before);
});

test("with --project and no answer the command fails and says to keep the idea", () => {
  const r = run(["--project", "backend", "Later", "why"], { env: { PATCHBAY_ASK_WAIT_MS: "150" } });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /did not answer.*\n.*keep the idea in your notes until this command says it is saved; a repeat is not written twice/);
  assert.equal(r.stdout, "");
  assert.deepEqual(readdirSync(join(home, "data", "patchbay", "agent-asks")), []);
});

test("the installed copies run outside any package.json, where Node reads them as CommonJS: no import in any bin script", () => {
  const outside = mkdtempSync(join(tmpdir(), "pb-bin-installed-"));
  try {
    for (const name of ["patchbay-idea", "patchbay-beside", "patchbay-state", "patchbay-start", "patchbay-report"]) {
      copyFileSync(join(dirname(cli), name), join(outside, name));
      assert.doesNotMatch(readFileSync(join(outside, name), "utf8"), /^\s*import\s|\bimport\s*\(|\brequire\s*\(/m, name);
    }
    const env = { PATH: process.env.PATH, HERDR_APP_HOME: home };
    const idea = spawnSync(process.execPath, [join(outside, "patchbay-idea"), "Installed"], { encoding: "utf8", cwd: outside, env });
    assert.equal(idea.stderr, "");
    assert.equal(idea.stdout, "saved: Installed\n");
    const beside = spawnSync(process.execPath, [join(outside, "patchbay-beside")], { encoding: "utf8", cwd: outside, env });
    assert.equal(beside.status, 2);
    assert.match(beside.stderr, /^usage: patchbay-beside/);
    const state = spawnSync(process.execPath, [join(outside, "patchbay-state"), "--help"], { encoding: "utf8", cwd: outside, env });
    assert.equal(state.status, 0);
    assert.equal(state.stderr, "");
    assert.match(state.stdout, /^usage: patchbay-state/);
    const start = spawnSync(process.execPath, [join(outside, "patchbay-start"), "--help"], { encoding: "utf8", cwd: outside, env });
    assert.equal(start.status, 0);
    assert.equal(start.stderr, "");
    assert.match(start.stdout, /^usage: patchbay-start/);
    const report = spawnSync(process.execPath, [join(outside, "patchbay-report"), "--help"], { encoding: "utf8", cwd: outside, env });
    assert.equal(report.status, 0);
    assert.equal(report.stderr, "");
    assert.match(report.stdout, /^usage: patchbay-report/);
  } finally { rmSync(outside, { recursive: true }); }
});
