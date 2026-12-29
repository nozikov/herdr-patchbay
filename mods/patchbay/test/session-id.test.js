import { test } from "node:test";
import assert from "node:assert/strict";
import { knownId, codexIdOf, opencodeSessionArg, opencodeRows, piSessionArg, piSessionDir, piRows, pickLatest, sameAgentHere } from "../lib/session-id.js";

const UUID = "019a6f2e-1c2d-7e3f-8a9b-0c1d2e3f4a5b";
const START = Date.UTC(2026, 10, 16, 15, 27, 1);

test("knownId: a terminal's stand-in id is never a session id to copy", () => {
  assert.equal(knownId("0a1b2c3d-2222-4222-8333-444455556666"), "0a1b2c3d-2222-4222-8333-444455556666");
  assert.equal(knownId("ses_e2c398425ffebxiB6tveq7MbIK"), "ses_e2c398425ffebxiB6tveq7MbIK");
  assert.equal(knownId("t-t8z-93840"), null);
  assert.equal(knownId(""), null);
  assert.equal(knownId("a b"), null);
  assert.equal(knownId(undefined), null);
});

test("codexIdOf: the id from the rollout the process holds, or from its writer lock", () => {
  assert.equal(codexIdOf(`/h/.codex/sessions/2026/11/16/rollout-2026-11-16T15-27-01-${UUID}.jsonl\n`), UUID);
  assert.equal(codexIdOf(`id:${UUID}\n`), UUID);
  assert.equal(codexIdOf(""), null);
  assert.equal(codexIdOf("/h/notes.jsonl"), null);
});

test("opencodeSessionArg: a session named on the command line, unless it is forked into a new one", () => {
  assert.equal(opencodeSessionArg(["opencode", "-s", "ses_A1"]), "ses_A1");
  assert.equal(opencodeSessionArg(["opencode", "--session", "ses_A1"]), "ses_A1");
  assert.equal(opencodeSessionArg(["opencode", "--session=ses_A1"]), "ses_A1");
  assert.equal(opencodeSessionArg(["opencode", "--session", "ses_A1", "--fork"]), null);
  assert.equal(opencodeSessionArg(["opencode", "--continue"]), null);
  assert.equal(opencodeSessionArg(["opencode", "-s"]), null);
  assert.equal(opencodeSessionArg(undefined), null);
});

test("opencodeRows: sqlite3's JSON rows; an empty answer or garbage is no rows", () => {
  assert.deepEqual(opencodeRows('[{"id":"ses_A","directory":"/p","updated":5},{"id":1}]'), [{ id: "ses_A", directory: "/p", updated: 5 }]);
  assert.deepEqual(opencodeRows(""), []);
  assert.deepEqual(opencodeRows("Error: no such table"), []);
});

test("pickLatest: the latest session in the folder touched since the process started", () => {
  const rows = [
    { id: "ses_old", directory: "/p", updated: START - 1000 },
    { id: "ses_first", directory: "/p", updated: START + 1000 },
    { id: "ses_now", directory: "/p", updated: START + 9000 },
    { id: "ses_elsewhere", directory: "/q", updated: START + 20000 },
  ];
  assert.equal(pickLatest(rows, { cwd: "/p", startedAt: START, rivals: 1 }), "ses_now");
  assert.equal(pickLatest(rows.slice(0, 1), { cwd: "/p", startedAt: START, rivals: 1 }), null, "nothing written yet: no id");
});

test("pickLatest: two OpenCode sessions in one folder cannot be told apart, so no id rather than a guess", () => {
  const rows = [{ id: "ses_now", directory: "/p", updated: START + 9000 }];
  assert.equal(pickLatest(rows, { cwd: "/p", startedAt: START, rivals: 2 }), null);
  assert.equal(pickLatest(rows, { cwd: "/p", startedAt: NaN, rivals: 1 }), null);
  assert.equal(pickLatest(rows, { cwd: null, startedAt: START, rivals: 1 }), null);
});

test("sameAgentHere: live terminals running this agent in this folder, a session's own children (an agent beside) too", () => {
  const terms = [
    { address: "t1", program: { key: "opencode" }, foreground: { argv: ["opencode"], cwd: "/p" } },
    { address: "t2", parent: "t0", program: null, foreground: { name: "opencode.exe", argv: ["opencode"], cwd: "/p" } },
    { address: "t3", program: null, foreground: { name: "node", argv: ["/usr/bin/node", "/n/bin/pi"], cwd: "/p" } },
    { address: "t4", program: { key: "opencode" }, foreground: { argv: ["opencode"], cwd: "/q" } },
    { address: "t5", state: "dead", program: { key: "opencode" }, foreground: { argv: ["opencode"], cwd: "/p" } },
    { address: "t6", program: { key: "claude" }, foreground: { argv: ["claude"], cwd: "/p" } },
  ];
  assert.equal(sameAgentHere(terms, "opencode", "/p"), 2);
  assert.equal(sameAgentHere(terms, "pi", "/p"), 1);
  assert.equal(sameAgentHere(terms, "opencode", "/q"), 1);
});

test("piSessionArg: an id or a session file named on the command line; a fork or no session at all is not it", () => {
  const id = "01a1cf52-a174-75d3-b882-5ff95f8b56f5";
  assert.equal(piSessionArg(["pi", "--session", id]), id);
  assert.equal(piSessionArg(["pi", "--session-id", id]), id);
  assert.equal(piSessionArg(["pi", `--session=/h/.pi/agent/sessions/--p--/2026-11-12T10-34-21-432Z_${id}.jsonl`]), id);
  assert.equal(piSessionArg(["pi", "--session", "01a1cf"]), null, "a partial id is looked up, not copied");
  assert.equal(piSessionArg(["pi", "--fork", id]), null);
  assert.equal(piSessionArg(["pi", "--no-session"]), null);
});

test("piSessionDir: Pi's folder for a working directory", () => {
  assert.equal(piSessionDir("/Users/me/IdeaProjects/Ashdown/patrons-OPC"), "--Users-me-IdeaProjects-Ashdown-patrons-OPC--");
});

test("piRows: modification times and session files, the id from the file name", () => {
  const id = "01a1cf52-a174-75d3-b882-5ff95f8b56f5";
  assert.deepEqual(piRows(`1794843102 /h/s/--p--/2026-11-12T10-34-21-432Z_${id}.jsonl\nnoise\n`, "/p"), [{ id, directory: "/p", updated: 1794843102000 }]);
  assert.deepEqual(piRows("", "/p"), []);
});
