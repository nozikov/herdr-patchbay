import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resetHost } from "./stubs/ui.mjs";
import { PAGE, LINE_CAP, HITS_PER_FILE } from "../lib/history.js";
import { HISTORY_AGENTS } from "../lib/history-agents.js";

const { ANTIGRAVITY_TIMEOUT_MS } = await import("../io/history-antigravity.js");
const { HEAD_BYTES, TAIL_BYTES, SEARCH_TIMEOUT_MS, readEnds, codexTitles, sideIds, outsideSessions, folderExists } = await import("../io/history.js");
const { FILES_PER_STAT, searchLogs, recentLogs, moreLogs } = await import("../io/history-search.js");
const { find: codexLogFinder } = await import("../io/session-id.js");

const fixture = (name) => readFileSync(new URL(`./fixtures/history/${name}`, import.meta.url), "utf8");
const CLAUDE_TEXT = fixture("claude-plain.jsonl");
const TOOL_ONLY_TEXT = fixture("claude-tool-only.jsonl");
const CODEX_TEXT = fixture("codex-plain.jsonl");
const CODEX_ID = "01a1d09b-92d2-75b1-a4e1-506e504aaf7a";
const idN = (n) => `0b6c2f5e-1a2b-4c3d-8e9f-${String(n).padStart(12, "0")}`;
const claudePath = (n) => `/h/.claude/projects/-Users-a-p/${idN(n)}.jsonl`;
const CODEX_PATH = `/h/.codex/sessions/2026/11/12/rollout-2026-11-12T19-33-39-${CODEX_ID}.jsonl`;
const SUBAGENT_PATH = "/h/.claude/projects/-Users-a-p/0b6c2f5e-1a2b-4c3d-8e9f-000000000001/subagents/agent-a1b2.jsonl";
const ok = (stdout = "") => ({ code: 0, stdout, stderr: "" });
const NONE = { code: 1, stdout: "", stderr: "" };

beforeEach(() => resetHost({ home: "/h" }));

const patternsOf = (args) => args.filter((_, i) => args[i - 1] === "-e").map((p) => new RegExp(p.replaceAll("(?i:", "(?:"), "i"));
const turnLines = (text, args) => text.split("\n").filter((l) => l && patternsOf(args).some((re) => re.test(l)));
const isLinesQuery = (c) => c.cmd === "rg" && c.args.includes("--max-columns");

function logWorld(files, { words = {}, counts = {} } = {}) {
  const calls = [];
  const has = (path, word) => (words[word] ?? Object.keys(files)).includes(path);
  const answer = (cmd, args) => {
    const targets = args.slice(args.indexOf("--") + 1);
    if (cmd === "rg" && args[0] === "-l") {
      const word = args[args.indexOf("-e") + 1];
      const found = Object.keys(files).filter((p) => has(p, word) && targets.some((t) => p === t || p.startsWith(`${t}/`)));
      return found.length ? ok(`${found.join("\n")}\n`) : NONE;
    }
    if (cmd === "rg" && args[0] === "-c") return ok(targets.filter((p) => counts[p] !== undefined).map((p) => `${p}:${counts[p]}\n`).join(""));
    if (cmd === "rg") return ok(targets.flatMap((p) => turnLines(files[p].text, args).map((l) => `${p}:${l}\n`)).join(""));
    if (cmd === "stat") return ok(args.slice(2).map((p) => `${files[p].mtime} ${p}\n`).join(""));
    if (cmd === "head" || cmd === "tail") return ok(files[args[2]].text);
    if (cmd === "find") return ok(Object.keys(files).filter((p) => p.startsWith(`${args[0]}/`)).map((p) => `${p}\n`).join(""));
    return NONE;
  };
  const run = async (cmd, args, options) => { calls.push({ cmd, args, options }); return answer(cmd, args); };
  return { calls, run };
}

const noIndex = async () => null;
const READ_POOL_MAX = 8;
const EMPTY_RESULT = { convs: [], hits: new Map(), counts: new Map(), inFiles: new Set(), rest: [], failed: false };

test("two words: the second rg searches only the files of the first", async () => {
  const files = { [claudePath(1)]: { text: CLAUDE_TEXT, mtime: 10 }, [claudePath(2)]: { text: CLAUDE_TEXT, mtime: 20 } };
  const { calls, run } = logWorld(files, { words: { first: [claudePath(1), claudePath(2)], second: [claudePath(2)] } });
  await searchLogs(["first", "second"], { run, read: noIndex });
  const queries = calls.filter((c) => c.cmd === "rg");
  assert.deepEqual(queries[0].args.slice(-4), ["--", "/h/.claude/projects", "/h/.codex/sessions", "/h/.pi/agent/sessions"]);
  assert.deepEqual(queries[1].args.slice(-3), ["--", claudePath(1), claudePath(2)]);
  assert.deepEqual(calls.find((c) => c.cmd === "stat"), { cmd: "stat", args: ["-f", "%m %N", claudePath(2)], options: { timeout: SEARCH_TIMEOUT_MS } });
});

test("rg exit code 1 is nothing found in the files: only the bases of OpenCode and Antigravity are asked, and no file is stated or read", async () => {
  const { calls, run } = logWorld({}, {});
  const r = await searchLogs(["absent"], { run, read: noIndex });
  assert.deepEqual(r.convs, []);
  assert.equal(r.hits.size, 0);
  assert.deepEqual(calls.map((c) => c.cmd), ["sh", "rg", "sqlite3", "sqlite3"]);
});

test("no rg, or an rg killed by its timeout, fails the search instead of saying nothing was found", async () => {
  const missing = async () => { throw new Error("rg: not installed"); };
  await assert.rejects(searchLogs(["first"], { run: missing, read: noIndex }));
  const killed = async (cmd) => (cmd === "rg" ? { code: 137, stdout: "", stderr: "" } : NONE);
  await assert.rejects(searchLogs(["first"], { run: killed, read: noIndex }));
});

test("a program stopped by its time limit or a signal marks the answer as not whole; one that is not installed does not", async () => {
  const stopped = () => { throw new Error("`herdr.exec`: sqlite3 took longer than 15 s and was stopped"); };
  const missing = () => { throw new Error("`herdr.exec`: cannot run sqlite3: No such file or directory (os error 2)"); };
  const killed = () => ({ code: 137, stdout: "", stderr: "" });
  const failed = async (base) => (await searchLogs(["first"], { run: async (cmd) => (cmd === "sqlite3" ? base() : NONE), read: noIndex })).failed;
  assert.deepEqual([await failed(stopped), await failed(killed), await failed(missing), await failed(() => NONE)], [true, true, false, false]);
  const later = await moreLogs({ words: [], rest: [{ agent: "opencode", id: "ses_a", path: "opencode:ses_a", mtime: 1 }], inFiles: new Set() },
    { run: async () => stopped(), read: noIndex });
  assert.equal(later.failed, true);
});

test("rg exit code 2 with nothing printed (a missing agent folder) is nothing found, not a failure", async () => {
  const run = async () => ({ code: 2, stdout: "", stderr: "rg: /h/.codex/sessions: No such file or directory" });
  assert.deepEqual(await searchLogs(["first"], { run, read: noIndex }), EMPTY_RESULT);
});

test("rg exit code 2 still gives the matches it printed: one vanished file does not void the search", async () => {
  const files = { [claudePath(1)]: { text: CLAUDE_TEXT, mtime: 10 } };
  const base = logWorld(files);
  const run = async (cmd, args, o) => {
    const r = await base.run(cmd, args, o);
    return cmd === "rg" ? { ...r, code: 2, stderr: "rg: gone.jsonl: No such file" } : r;
  };
  const r = await searchLogs(["first"], { run, read: noIndex });
  assert.deepEqual(r.convs.map((c) => c.id), [idN(1)]);
});

test("a file with a match only in a tool result is read but has no hit", async () => {
  const files = { [claudePath(1)]: { text: CLAUDE_TEXT, mtime: 10 }, [claudePath(2)]: { text: TOOL_ONLY_TEXT, mtime: 20 } };
  const { run } = logWorld(files, { words: { "ab-2052": [claudePath(2)] } });
  const r = await searchLogs(["ab-2052"], { run, read: noIndex });
  assert.deepEqual(r.convs.map((c) => c.path), [claudePath(2)]);
  assert.equal(r.hits.size, 0);
});

test("a task number only in the records' branch is no text hit, but the conversation is read for its metadata", async () => {
  const branched = CLAUDE_TEXT.replaceAll('"gitBranch":"feature/X-1"', '"gitBranch":"feature/AB-2052"');
  const { run } = logWorld({ [claudePath(1)]: { text: branched, mtime: 10 } });
  const r = await searchLogs(["ab-2052"], { run, read: noIndex });
  assert.equal(r.hits.size, 0);
  assert.deepEqual(r.convs.map((c) => c.branch), ["feature/AB-2052"]);
});

test("each agent's files get lines queries with that agent's text-turn marker", async () => {
  const files = { [claudePath(1)]: { text: CLAUDE_TEXT, mtime: 10 }, [CODEX_PATH]: { text: CODEX_TEXT, mtime: 20 } };
  const { calls, run } = logWorld(files);
  await searchLogs(["question"], { run, read: noIndex });
  const queries = calls.filter(isLinesQuery).map((c) => [c.args.at(-1), c.args[c.args.indexOf("-e") + 1]]);
  assert.deepEqual(queries.sort(), [
    [CODEX_PATH, `(?:${HISTORY_AGENTS.codex.countPattern}).*(?i:question)`],
    [claudePath(1), `(?:${HISTORY_AGENTS.claude.countPattern}).*(?i:question)`],
  ].sort());
});

test("the lines query caps columns at 65536 and matches per file at 8", async () => {
  const files = { [claudePath(1)]: { text: CLAUDE_TEXT, mtime: 10 } };
  const { calls, run } = logWorld(files);
  await searchLogs(["first", "answer"], { run, read: noIndex });
  const lines = calls.find(isLinesQuery);
  assert.equal(lines.args[lines.args.indexOf("--max-columns") + 1], String(LINE_CAP));
  assert.equal(lines.args[lines.args.indexOf("-m") + 1], String(HITS_PER_FILE));
  assert.equal(LINE_CAP, 65536);
  assert.equal(HITS_PER_FILE, 8);
});

const linesQueries = (calls) => calls.filter(isLinesQuery).map((c) => c.args.slice(c.args.indexOf("--") + 1));
const HERDR_EXEC_OUTPUT_BYTES = 8 * 1024 * 1024;

test("a search reads only the newest page of files; the older ones wait in rest, newest first, and moreLogs reads them", async () => {
  const files = Object.fromEntries(Array.from({ length: PAGE + 5 }, (_, i) => [claudePath(i + 1), { text: CLAUDE_TEXT, mtime: i + 1 }]));
  const { calls, run } = logWorld(files);
  const first = await searchLogs(["first"], { run, read: noIndex });
  const targets = linesQueries(calls).flat();
  assert.equal(targets.length, PAGE);
  assert.equal(new Set(targets).size, PAGE);
  assert.ok(!targets.includes(claudePath(5)) && targets.includes(claudePath(6)) && targets.includes(claudePath(PAGE + 5)));
  assert.deepEqual(first.rest.map((l) => l.path), [5, 4, 3, 2, 1].map(claudePath));
  assert.equal(first.inFiles.size, PAGE + 5);
  calls.length = 0;
  const more = await moreLogs({ ...first, words: ["first"] }, { run, read: noIndex });
  assert.deepEqual(linesQueries(calls).flat().sort(), [1, 2, 3, 4, 5].map(claudePath).sort());
  assert.ok(!calls.some((c) => c.cmd === "rg" && c.args[0] === "-l") && !calls.some((c) => c.cmd === "stat" || c.cmd === "find"));
  assert.deepEqual([more.convs.length, more.hits.size, more.rest.length, more.inFiles === first.inFiles], [5, 5, 0, true]);
});

test("moreLogs with nothing left, or of a search gone stale, reads nothing", async () => {
  const { calls, run } = logWorld({ [claudePath(1)]: { text: CLAUDE_TEXT, mtime: 1 } });
  assert.deepEqual(await moreLogs({ words: [], rest: [], inFiles: new Set() }, { run, read: noIndex }), EMPTY_RESULT);
  const rest = [{ agent: "claude", path: claudePath(1), id: idN(1), mtime: 1000 }];
  assert.deepEqual(await moreLogs({ words: [], rest, inFiles: new Set() }, { run, read: noIndex, stale: () => true }), EMPTY_RESULT);
  assert.equal(calls.length, 0);
});

test("every lines query holds so few files that eight lines of 64 KiB per file, path included, fit Herdr's 8 MiB output", async () => {
  const files = Object.fromEntries(Array.from({ length: PAGE }, (_, i) => [claudePath(i + 1), { text: CLAUDE_TEXT, mtime: i + 1 }]));
  const { calls, run } = logWorld(files);
  await searchLogs(["first"], { run, read: noIndex });
  const queries = linesQueries(calls);
  assert.ok(queries.length > 1);
  assert.ok(queries.every((q) => q.length * HITS_PER_FILE * 2 * LINE_CAP <= HERDR_EXEC_OUTPUT_BYTES));
});

test("a lines query that fails loses only its own files' hits", async () => {
  const files = Object.fromEntries(Array.from({ length: PAGE }, (_, i) => [claudePath(i + 1), { text: CLAUDE_TEXT, mtime: i + 1 }]));
  const base = logWorld(files);
  const run = async (cmd, args, o) => {
    if (cmd === "rg" && args.includes("--max-columns") && args.includes(claudePath(PAGE))) throw new Error("output over the cap");
    return base.run(cmd, args, o);
  };
  const r = await searchLogs(["first"], { run, read: noIndex });
  assert.ok(r.hits.size > 0 && r.hits.size < PAGE);
  assert.ok(!r.hits.has(claudePath(PAGE)) && r.hits.has(claudePath(1)));
  assert.equal(r.convs.length, PAGE);
});

test("a log whose id is unknown (a subagent's agent-*.jsonl) is never stated, read or a conversation, so it crowds out nothing", async () => {
  const files = Object.fromEntries(Array.from({ length: PAGE }, (_, i) => [claudePath(i + 1), { text: CLAUDE_TEXT, mtime: i + 1 }]));
  files[SUBAGENT_PATH] = { text: CLAUDE_TEXT, mtime: 9999 };
  const { calls, run } = logWorld(files);
  const r = await searchLogs(["first"], { run, read: noIndex });
  assert.ok(!calls.slice(1).some((c) => c.args.includes(SUBAGENT_PATH)));
  assert.equal(r.convs.length, PAGE);
  assert.ok(r.convs.every((c) => c.id));
});

test("a search gives conversations with times in milliseconds, hits and counts by path, one rg -c per agent", async () => {
  const files = { [claudePath(1)]: { text: CLAUDE_TEXT, mtime: 1700000000 }, [CODEX_PATH]: { text: CODEX_TEXT, mtime: 1700000100 } };
  const { calls, run } = logWorld(files, { counts: { [claudePath(1)]: 4, [CODEX_PATH]: 2 } });
  const r = await searchLogs(["question"], { run, read: noIndex });
  assert.deepEqual(r.convs.map((c) => [c.agent, c.id, c.at]), [["codex", CODEX_ID, 1700000100000], ["claude", idN(1), 1700000000000]]);
  assert.deepEqual([...r.hits.keys()], [CODEX_PATH, claudePath(1)]);
  assert.deepEqual(r.counts, new Map([[claudePath(1), 4], [CODEX_PATH, 2]]));
  const countCalls = calls.filter((c) => c.cmd === "rg" && c.args[0] === "-c");
  assert.deepEqual(countCalls.map((c) => c.args[c.args.indexOf("-e") + 1]), [HISTORY_AGENTS.claude.countPattern, HISTORY_AGENTS.codex.countPattern]);
});

test("every program of a search runs with the search timeout, the shell that asks Antigravity's base with its own shorter one", async () => {
  const { calls, run } = logWorld({ [claudePath(1)]: { text: CLAUDE_TEXT, mtime: 10 } });
  await searchLogs(["first"], { run, read: noIndex });
  assert.ok(calls.length > 4);
  assert.ok(calls.every((c) => c.options?.timeout === (c.cmd === "sh" ? ANTIGRAVITY_TIMEOUT_MS : SEARCH_TIMEOUT_MS)));
});

test("a Codex conversation without a title takes it from session_index.jsonl, read once", async () => {
  const files = { [claudePath(1)]: { text: CLAUDE_TEXT, mtime: 10 }, [CODEX_PATH]: { text: CODEX_TEXT, mtime: 20 } };
  const { run } = logWorld(files);
  const reads = [];
  const index = [
    JSON.stringify({ id: CODEX_ID, thread_name: "old name", updated_at: "2026-11-01T00:00:00Z" }),
    "{not json",
    JSON.stringify({ id: CODEX_ID, thread_name: "Fine column", updated_at: "2026-11-12T00:00:00Z" }),
    JSON.stringify({ id: idN(1), thread_name: "not for Claude" }),
  ].join("\n");
  const read = async (path) => { reads.push(path); return index; };
  const r = await searchLogs(["question"], { run, read });
  assert.deepEqual(reads, ["/h/.codex/session_index.jsonl"]);
  assert.equal(r.convs.find((c) => c.agent === "codex").title, "Fine column");
  assert.equal(r.convs.find((c) => c.agent === "claude").title, null);
});

test("codexTitles: a missing index is an empty map; an empty name is no title", async () => {
  assert.deepEqual(await codexTitles({ read: noIndex }), new Map());
  const read = async () => `${JSON.stringify({ id: CODEX_ID, thread_name: "  " })}\n`;
  assert.deepEqual(await codexTitles({ read }), new Map());
});

test("the cut first line of a tail is dropped", async () => {
  const lines = ['{"n":1}', '{"n":2}', '{"n":3}'];
  const cut = `"n":1}\n${lines.slice(1).join("\n")}\n`;
  const run = async (cmd) => ok(cmd === "head" ? `${lines.join("\n")}\n` : cut);
  assert.deepEqual(await readEnds("/h/x.jsonl", { run }), { head: lines, tail: lines.slice(1), whole: false });
});

test("a tail that holds the whole file keeps its first line, even when the head was cut mid-line", async () => {
  const whole = '{"n":1}\n{"n":2}\n{"n":3}\n';
  const run = async (cmd) => ok(cmd === "head" ? whole.slice(0, 12) : whole);
  assert.deepEqual((await readEnds("/h/x.jsonl", { run })).tail, ['{"n":1}', '{"n":2}', '{"n":3}']);
  const small = async () => ok(whole);
  assert.deepEqual(await readEnds("/h/x.jsonl", { run: small }), { head: ['{"n":1}', '{"n":2}', '{"n":3}'], tail: ['{"n":1}', '{"n":2}', '{"n":3}'], whole: true });
});

test("readEnds reads the head and tail byte counts as arguments", async () => {
  const calls = [];
  await readEnds("/h/a b.jsonl", { run: async (cmd, args) => { calls.push([cmd, args]); return ok(""); } });
  assert.deepEqual(calls, [["head", ["-c", String(HEAD_BYTES), "/h/a b.jsonl"]], ["tail", ["-c", String(TAIL_BYTES), "/h/a b.jsonl"]]]);
  assert.equal(HEAD_BYTES, 65536);
  assert.equal(TAIL_BYTES, 262144);
});

test("recent: find per root of every age, the newest page is read and counted, the older logs wait in rest, no hits", async () => {
  const files = Object.fromEntries(Array.from({ length: PAGE + 3 }, (_, i) => [claudePath(i + 1), { text: CLAUDE_TEXT, mtime: i + 1 }]));
  files[CODEX_PATH] = { text: CODEX_TEXT, mtime: PAGE };
  const { calls, run } = logWorld(files, { counts: { [CODEX_PATH]: 2 } });
  const r = await recentLogs({ run, read: noIndex });
  const finds = calls.filter((c) => c.cmd === "find");
  assert.deepEqual(finds.map((c) => c.args), [
    HISTORY_AGENTS.claude.findArgs("/h/.claude/projects"),
    HISTORY_AGENTS.codex.findArgs("/h/.codex/sessions"),
    HISTORY_AGENTS.pi.findArgs("/h/.pi/agent/sessions"),
  ]);
  assert.equal(calls.filter((c) => c.cmd === "head").length, PAGE);
  assert.equal(r.convs.length, PAGE);
  assert.ok(r.convs.some((c) => c.id === idN(PAGE + 3)) && r.convs.some((c) => c.agent === "codex"));
  assert.deepEqual(r.rest.map((l) => l.path), [4, 3, 2, 1].map(claudePath));
  assert.equal(r.hits.size, 0);
  assert.equal(r.counts.get(CODEX_PATH), 2);
});

test("more files than one stat holds are stated in several calls and none is lost", async () => {
  const files = Object.fromEntries(Array.from({ length: FILES_PER_STAT + 7 }, (_, i) => [claudePath(i + 1), { text: CLAUDE_TEXT, mtime: i + 1 }]));
  const { calls, run } = logWorld(files);
  const r = await recentLogs({ run, read: noIndex });
  const stats = calls.filter((c) => c.cmd === "stat");
  assert.deepEqual(stats.map((c) => c.args.length - 2).sort((a, b) => a - b), [7, FILES_PER_STAT]);
  assert.equal(r.convs.length + r.rest.length, FILES_PER_STAT + 7);
});

const SNAPSHOT = JSON.stringify({ type: "file-history-snapshot", messageId: "m1", snapshot: { trackedFileBackups: {} } });
const OPENING = CLAUDE_TEXT.split("\n")[0];
const isOpeningQuery = (c) => c.cmd === "rg" && c.args.includes(HISTORY_AGENTS.claude.personPattern);

function longHeadWorld(path, { found = `${OPENING}\n` } = {}) {
  const base = logWorld({ [path]: { text: CLAUDE_TEXT, mtime: 10 } });
  const run = async (cmd, args, o) => {
    if (cmd === "head") { base.calls.push({ cmd, args, options: o }); return ok(`${SNAPSHOT}\n${SNAPSHOT}\n`); }
    if (cmd === "tail") { base.calls.push({ cmd, args, options: o }); return ok(`ut off\n${CLAUDE_TEXT.split("\n").slice(6).join("\n")}`); }
    if (isOpeningQuery({ cmd, args })) { base.calls.push({ cmd, args, options: o }); return found ? ok(found) : NONE; }
    return base.run(cmd, args, o);
  };
  return { calls: base.calls, run };
}

test("a log whose head is all snapshots finds its first message with one rg of the person marker over that file", async () => {
  const { calls, run } = longHeadWorld(claudePath(1));
  const r = await recentLogs({ run, read: noIndex });
  assert.deepEqual(r.convs.map((c) => [c.first?.text, c.cwd]), [["first question", "/Users/a/p"]]);
  const lookups = calls.filter(isOpeningQuery);
  assert.equal(lookups.length, 1);
  assert.deepEqual(lookups[0].args.slice(-2), ["--", claudePath(1)]);
  assert.equal(lookups[0].options.timeout, SEARCH_TIMEOUT_MS);
});

test("with no opening found the log is still listed by the person's turn in its tail", async () => {
  const { run } = longHeadWorld(claudePath(1), { found: "" });
  const r = await recentLogs({ run, read: noIndex });
  assert.deepEqual(r.convs.map((c) => [c.first, c.cwd]), [[null, "/Users/a/p"]]);
});

test("a log read whole, or with its first message in the head, needs no opening lookup", async () => {
  const late = `${SNAPSHOT}\n${SNAPSHOT}\n${CLAUDE_TEXT}`;
  const { calls, run } = logWorld({ [claudePath(1)]: { text: late, mtime: 10 }, [claudePath(2)]: { text: CLAUDE_TEXT, mtime: 20 } });
  const r = await recentLogs({ run, read: noIndex });
  assert.deepEqual(r.convs.map((c) => c.first?.text), ["first question", "first question"]);
  assert.ok(!calls.some(isOpeningQuery));
});

test("sideIds with no side-branch records is an empty set", async () => {
  assert.deepEqual(await sideIds(), new Set());
});

test("folderExists asks test -d", async () => {
  const calls = [];
  const run = async (cmd, args) => { calls.push([cmd, args]); return args[1] === "/there" ? ok() : NONE; };
  assert.equal(await folderExists("/there", { run }), true);
  assert.equal(await folderExists("/gone", { run }), false);
  assert.equal(await folderExists(null, { run }), false);
  assert.deepEqual(calls, [["test", ["-d", "/there"]], ["test", ["-d", "/gone"]]]);
});

function processWorld({ sessionFiles = [], procs = {}, rollouts = {} }) {
  const calls = [];
  const run = async (cmd, args, options) => {
    calls.push({ cmd, args, options });
    if (cmd === "find") return ok(sessionFiles.map((pid) => `/h/.claude/sessions/${pid}.json\n`).join(""));
    if (cmd === "ps") return ok(Object.entries(procs).map(([p, [pp, argv]]) => ` ${p} ${pp} ${argv}\n`).join(""));
    if (cmd === "sh") return rollouts[args[3]] ? ok(`${rollouts[args[3]]}\n`) : ok("");
    return NONE;
  };
  const read = async (path) => JSON.stringify({ pid: 0, sessionId: `s-${path.split("/").pop().replace(".json", "")}` });
  return { calls, run, read };
}

test("a session file of a dead pid or of a Herdr terminal's pid is not outside; one ps reads every process", async () => {
  const { run, read, calls } = processWorld({ sessionFiles: [100, 200, 300], procs: { 100: [1, "claude"], 300: [1, "claude --resume x"] } });
  assert.deepEqual(await outsideSessions([300], { run, read }), new Set(["s-100"]));
  assert.deepEqual(calls.filter((c) => c.cmd === "ps").map((c) => c.args), [["-axo", "pid=,ppid=,args="]]);
});

test("a stale session file whose pid now belongs to another program is not outside", async () => {
  const { run, read } = processWorld({ sessionFiles: [100, 101], procs: { 100: [1, "/usr/bin/vim notes"], 101: [1, "node /opt/bin/claude"] } });
  assert.deepEqual(await outsideSessions([], { run, read }), new Set(["s-101"]));
});

test("a Claude under a Herdr terminal's shell is Herdr's own: the caller may pass the shell's pid, not Claude's", async () => {
  const { run, read } = processWorld({ sessionFiles: [100], procs: { 100: [50, "claude"], 50: [40, "-zsh"], 40: [1, "herdr"] } });
  assert.deepEqual(await outsideSessions([40], { run, read }), new Set());
});

const codexProcs = (pids, parents = {}, argv = {}) => Object.fromEntries(pids.map((p) => [p, [parents[p] ?? 1, argv[p] ?? "/opt/bin/codex"]]));

test("a Codex outside Herdr is found by its rollout; a Codex under a Herdr terminal or under another Codex is not outside", async () => {
  const rollout = (id) => `/h/.codex/sessions/2026/11/12/rollout-2026-11-12T19-33-39-${id}.jsonl`;
  const { run, read, calls } = processWorld({
    procs: { ...codexProcs([10, 11, 20, 21], { 11: 10, 20: 5, 21: 20 }), 5: [1, "-zsh"] },
    rollouts: { 10: rollout(CODEX_ID), 11: rollout(idN(11)), 20: rollout(idN(20)), 21: rollout(idN(21)) },
  });
  assert.deepEqual(await outsideSessions([5], { run, read }), new Set([CODEX_ID]));
  const finds = calls.filter((c) => c.cmd === "sh");
  assert.deepEqual(finds.map((c) => c.args), [["-c", codexLogFinder, "patchbay", "10"]]);
  assert.equal(finds[0].options.timeout, 5000);
});

test("a Codex app-server is the chat's own, never an outside session", async () => {
  const { run, read, calls } = processWorld({
    procs: codexProcs([30, 31], {}, { 30: "/h/.codex/packages/app-server-daemon/bin/codex app-server --listen x", 31: "/h/.codex/packages/app-server-daemon/bin/codex app-server daemon pid-update-loop" }),
    rollouts: { 30: `/h/.codex/sessions/2026/11/12/rollout-2026-11-12T19-33-39-${CODEX_ID}.jsonl` },
  });
  assert.deepEqual(await outsideSessions([], { run, read }), new Set());
  assert.ok(!calls.some((c) => c.cmd === "sh"));
});

test("at most eight Codex processes are looked up", async () => {
  const { run, read, calls } = processWorld({ procs: codexProcs(Array.from({ length: 12 }, (_, i) => 100 + i)) });
  await outsideSessions([], { run, read });
  assert.equal(calls.filter((c) => c.cmd === "sh").length, 8);
});

test("a failed exec gives the empty value, not a throw", async () => {
  const run = async () => { throw new Error("`herdr.exec`: cannot run rg: No such file or directory (os error 2)"); };
  const read = async () => { throw new Error("unreadable"); };
  await assert.rejects(searchLogs(["a", "b"], { run, read }), "a search whose first rg never ran is a failed search, not an empty one");
  assert.deepEqual(await recentLogs({ run, read }), EMPTY_RESULT);
  assert.deepEqual(await readEnds("/h/x.jsonl", { run }), { head: [], tail: [], whole: true });
  assert.deepEqual(await outsideSessions([1], { run, read }), new Set());
  assert.equal(await folderExists("/h", { run }), false);
});

test("every rg reads ignored files too: a home that is a dotfiles repo ignoring .claude must still be searched", async () => {
  const { calls, run } = logWorld({ [claudePath(1)]: { text: CLAUDE_TEXT, mtime: 10 } });
  await searchLogs(["first"], { run, read: noIndex });
  const rgs = calls.filter((c) => c.cmd === "rg");
  assert.ok(rgs.length >= 3);
  assert.ok(rgs.every((c) => c.args.includes("--no-ignore")));
});

test("inFiles names the conversations whose file holds every word", async () => {
  const { run } = logWorld({ [claudePath(1)]: { text: CLAUDE_TEXT, mtime: 10 } });
  assert.deepEqual((await searchLogs(["first"], { run, read: noIndex })).inFiles, new Set([claudePath(1)]));
});

test("a conversation whose stored name holds every word is located by id and read, though its file lacks the words", async () => {
  const files = { [claudePath(1)]: { text: CLAUDE_TEXT, mtime: 10 }, [claudePath(2)]: { text: CLAUDE_TEXT, mtime: 20 } };
  const { calls, run } = logWorld(files, { words: { overdue: [] } });
  const names = new Map([[idN(1), { name: "Overdue fines", task: "" }]]);
  const r = await searchLogs(["overdue"], { names, run, read: noIndex });
  assert.deepEqual(r.convs.map((c) => c.id), [idN(1)]);
  assert.deepEqual(r.inFiles, new Set());
  assert.deepEqual(calls.filter((c) => c.cmd === "find").map((c) => c.args), [
    HISTORY_AGENTS.claude.findArgs("/h/.claude/projects"), HISTORY_AGENTS.codex.findArgs("/h/.codex/sessions"),
    HISTORY_AGENTS.pi.findArgs("/h/.pi/agent/sessions")]);
});

test("a Codex conversation whose index title holds every word is located and carries that title", async () => {
  const { run } = logWorld({ [CODEX_PATH]: { text: CODEX_TEXT, mtime: 10 } }, { words: { archive: [] } });
  const read = async () => `${JSON.stringify({ id: CODEX_ID, thread_name: "Archive ISBNs" })}\n`;
  const r = await searchLogs(["archive"], { run, read });
  assert.deepEqual(r.convs.map((c) => [c.id, c.title]), [[CODEX_ID, "Archive ISBNs"]]);
});

test("no metadata candidate, or one already in the file chain, lists no folders", async () => {
  const { calls, run } = logWorld({ [claudePath(1)]: { text: CLAUDE_TEXT, mtime: 10 } });
  const names = new Map([[idN(1), { name: "first", task: "" }]]);
  const r = await searchLogs(["first"], { names, run, read: noIndex });
  assert.equal(r.convs.length, 1);
  assert.ok(!calls.some((c) => c.cmd === "find"));
});

const staleAfter = (calls, done) => () => calls.some(done);

test("a search that turns stale stops between its steps and runs no further program", async () => {
  const files = Object.fromEntries(Array.from({ length: PAGE }, (_, i) => [claudePath(i + 1), { text: CLAUDE_TEXT, mtime: i + 1 }]));
  const steps = [
    ["the first rg -l", (c) => c.cmd === "rg" && c.args[0] === "-l"],
    ["the stat", (c) => c.cmd === "stat"],
    ["the first lines query", isLinesQuery],
    ["the first read", (c) => c.cmd === "head"],
  ];
  for (const [name, done] of steps) {
    const { calls, run } = logWorld(files, { words: { first: Object.keys(files), question: Object.keys(files) } });
    const r = await searchLogs(["first", "question"], { run, read: noIndex, stale: staleAfter(calls, done) });
    assert.deepEqual(r, EMPTY_RESULT, name);
    const at = calls.findIndex(done);
    const later = calls.slice(at + 1).filter((c) => !done(c));
    assert.ok(later.length < READ_POOL_MAX, `${name}: ${later.map((c) => c.cmd).join(",")}`);
    assert.ok(!calls.some((c) => c.cmd === "rg" && c.args[0] === "-c"), `${name}: no counts`);
  }
});

test("recent logs that turn stale read no logs and count nothing", async () => {
  const files = { [claudePath(1)]: { text: CLAUDE_TEXT, mtime: 10 } };
  const { calls, run } = logWorld(files);
  const r = await recentLogs({ run, read: noIndex, stale: staleAfter(calls, (c) => c.cmd === "stat") });
  assert.deepEqual(r, EMPTY_RESULT);
  assert.ok(!calls.some((c) => c.cmd === "head" || c.cmd === "tail" || c.cmd === "rg"));
});

test("no words is no search", async () => {
  const { calls, run } = logWorld({});
  assert.deepEqual((await searchLogs([], { run })).convs, []);
  assert.equal(calls.length, 0);
});
