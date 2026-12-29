import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resetHost } from "./stubs/ui.mjs";

const { SEARCH_TIMEOUT_MS } = await import("../io/history.js");
const { searchLogs, recentLogs, moreLogs } = await import("../io/history-search.js");

const CLAUDE_TEXT = readFileSync(new URL("./fixtures/history/claude-plain.jsonl", import.meta.url), "utf8");
const CLAUDE_ID = "0b6c2f5e-1a2b-4c3d-8e9f-000000000001";
const CLAUDE_PATH = `/h/.claude/projects/-Users-a-p/${CLAUDE_ID}.jsonl`;
const DB = "/h/.local/share/opencode/opencode.db";
const ok = (stdout = "") => ({ code: 0, stdout, stderr: "" });
const NONE = { code: 1, stdout: "", stderr: "" };
const noIndex = async () => null;
const turnRow = (id, over) => ({ id, title: `title of ${id}`, cwd: "/w/patrons", role: "user", at: 100, back: 1, total: 1, opening: 1, near: null, text: "first words", ...over });

beforeEach(() => resetHost({ home: "/h" }));

function world({ sessions = [], rows = [], claudeMtime = 10, base = ok } = {}) {
  const calls = [];
  const answer = (cmd, args) => {
    if (cmd === "sqlite3" && args[3].includes("session_v2")) return base("[]");
    if (cmd === "sqlite3") return args[3].startsWith("WITH") ? base(JSON.stringify(rows.filter((r) => args[3].includes(`'${r.id}'`)))) : base(JSON.stringify(sessions));
    if (cmd === "rg" && args[0] === "-l") return ok(`${CLAUDE_PATH}\n`);
    if (cmd === "rg" && args[0] === "-c") return ok(`${CLAUDE_PATH}:4\n`);
    if (cmd === "rg") return ok(CLAUDE_TEXT.split("\n").filter(Boolean).map((l) => `${CLAUDE_PATH}:${l}\n`).join(""));
    if (cmd === "find") return ok(args[0] === "/h/.claude/projects" ? `${CLAUDE_PATH}\n` : "");
    if (cmd === "stat") return ok(`${claudeMtime} ${CLAUDE_PATH}\n`);
    if (cmd === "head" || cmd === "tail") return ok(CLAUDE_TEXT);
    return NONE;
  };
  const run = async (cmd, args, options) => { calls.push({ cmd, args, options }); return answer(cmd, args); };
  return { calls, run };
}

const asks = (calls) => calls.filter((c) => c.cmd === "sqlite3");

test("OpenCode's base is opened read-only, answers in JSON and runs under the search timeout", async () => {
  const { calls, run } = world();
  await recentLogs({ run, read: noIndex });
  assert.equal(asks(calls).length, 2, "one for each schema; no session, so no page is asked for");
  assert.deepEqual(asks(calls)[0].args.slice(0, 3), ["-readonly", "-json", DB]);
  assert.deepEqual(asks(calls)[0].options, { timeout: SEARCH_TIMEOUT_MS });
});

test("a search lists OpenCode sessions among the file logs by time; a text match is in inFiles, a title-only match is not", async () => {
  const sessions = [{ id: "ses_new", updated: 20000, inText: 1 }, { id: "ses_old", updated: 5000, inText: 0 }];
  const rows = [turnRow("ses_new", { near: "the first words", total: 7 }), turnRow("ses_old", { title: "First ideas" })];
  const { calls, run } = world({ sessions, rows });
  const r = await searchLogs(["first"], { run, read: noIndex });
  assert.deepEqual(r.convs.map((c) => [c.agent, c.id, c.at]).sort((a, b) => b[2] - a[2]),
    [["opencode", "ses_new", 20000], ["claude", CLAUDE_ID, 10000], ["opencode", "ses_old", 5000]]);
  assert.deepEqual(r.inFiles, new Set([CLAUDE_PATH, "opencode:ses_new"]));
  assert.equal(r.hits.get("opencode:ses_new").match, "first");
  assert.equal(r.hits.has("opencode:ses_old"), false);
  assert.deepEqual([r.counts.get("opencode:ses_new"), r.counts.get(CLAUDE_PATH)], [7, 4]);
  assert.equal(asks(calls).length, 4);
  assert.ok(asks(calls)[3].args[3].includes("'ses_new', 'ses_old'"));
});

test("a stored name's id reaches the base's candidates query", async () => {
  const { calls, run } = world();
  await searchLogs(["fines"], { names: new Map([["ses_named", { name: "Fines table", task: "" }]]), run, read: noIndex });
  assert.ok(asks(calls)[0].args[3].includes("OR s.id IN ('ses_named')"));
});

test("no sqlite3, a missing base or a broken answer leaves the file logs found and the search unbroken", async () => {
  for (const base of [() => NONE, () => ok("Error: unable to open database"), () => { throw new Error("no sqlite3"); }]) {
    const { run } = world({ sessions: [{ id: "ses_x", updated: 1, inText: 1 }], base });
    const r = await searchLogs(["first"], { run, read: noIndex });
    assert.deepEqual(r.convs.map((c) => c.id), [CLAUDE_ID]);
  }
});

test("a waiting page of OpenCode sessions asks only the base, once for each schema, and runs no file program", async () => {
  const rest = [{ agent: "opencode", id: "ses_a", path: "opencode:ses_a", mtime: 2000, inText: true }];
  const { calls, run } = world({ rows: [turnRow("ses_a")] });
  const r = await moreLogs({ words: [], rest, inFiles: new Set() }, { run, read: noIndex });
  assert.deepEqual(calls.map((c) => c.cmd), ["sqlite3", "sqlite3"]);
  assert.deepEqual(r.convs.map((c) => [c.id, c.first.text]), [["ses_a", "first words"]]);
});
