import "./stubs/hooks.mjs";
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { resetHost } from "./stubs/ui.mjs";

const { rowsOf } = await import("../lib/history.js");
const { ANTIGRAVITY, antigravityLogPath } = await import("../lib/history-antigravity.js");
const { ANTIGRAVITY_TIMEOUT_MS } = await import("../io/history-antigravity.js");
const { searchLogs, recentLogs, moreLogs } = await import("../io/history-search.js");

const SKIP = ["sqlite3", "rg"].some((program) => spawnSync(program, ["--version"]).status !== 0);
const noIndex = async () => null;
const idOf = (n) => `aa4f79bd-41e4-4f64-bfc6-${String(n).padStart(12, "0")}`;
const CLAUDE_ID = "0b6c2f5e-1a2b-4c3d-8e9f-000000000001";
const SCHEMA = "CREATE TABLE conversation_summaries (conversation_id text PRIMARY KEY, title text NOT NULL DEFAULT '', workspace_uris text NOT NULL, parent_conversation_id text NOT NULL DEFAULT '');";
const sqlText = (v) => `'${String(v).replaceAll("'", "''")}'`;
const summary = ({ id, title = "", folder = "/w/patrons", parent = "" }) =>
  `INSERT INTO conversation_summaries VALUES (${[id, title, JSON.stringify([`file://${folder}`]), parent].map(sqlText).join(", ")});`;
const prompt = (text) => ({ type: "USER_INPUT", status: "DONE", created_at: "2026-12-22T06:00:00Z", content: `<USER_REQUEST>\n${text}\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nlocal time\n</ADDITIONAL_METADATA>` });
const reply = (content) => ({ type: "PLANNER_RESPONSE", status: "DONE", created_at: "2026-12-22T06:00:09Z", model: "m-1", input_tokens: 4, content, thinking: "hiddenword" });

let home, root, db, calls;
beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "pb history?#%-"));
  root = join(home, ".gemini/antigravity-cli");
  db = join(root, "conversation_summaries.db");
  calls = [];
  mkdirSync(root, { recursive: true });
  resetHost({ home });
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

function sqlite(...statements) {
  const made = spawnSync("sqlite3", [db, statements.join("\n")], { encoding: "utf8" });
  assert.equal(made.status, 0, made.stderr);
}

function file(path, text, second) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  utimesSync(path, second, second);
}

const log = (n, records, second = n) => file(antigravityLogPath(root, idOf(n)), `${records.map((r, i) => JSON.stringify({ step_index: i, source: "X", ...r })).join("\n")}\n`, second);
const claudeLog = () => file(join(home, `.claude/projects/-w/${CLAUDE_ID}.jsonl`),
  `${JSON.stringify({ isSidechain: false, cwd: "/w/patrons", type: "user", message: { role: "user", content: "the isbn question" } })}\n`, 500);

function run(program, args, { timeout } = {}) {
  calls.push({ program, args, timeout });
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { timeout });
    const out = { stdout: "", stderr: "" };
    for (const name of ["stdout", "stderr"]) child[name].setEncoding("utf8").on("data", (d) => { out[name] += d; });
    child.on("error", reject).on("close", (code) => resolve({ code, ...out }));
  });
}
const recent = () => recentLogs({ run, read: noIndex });
const search = (...words) => searchLogs(words, { run, read: noIndex });
const ids = (r) => r.convs.map((c) => c.id);
const baseFiles = () => readdirSync(root).filter((n) => n.startsWith("conversation_summaries")).sort();
const digest = () => baseFiles().filter((n) => !n.endsWith("-shm")).map((n) => createHash("sha256").update(readFileSync(join(root, n))).digest("hex"));

function closedByAgy() {
  sqlite("PRAGMA wal_checkpoint(TRUNCATE);");
  for (const end of ["-wal", "-shm"]) rmSync(`${db}${end}`, { force: true });
}

function sampleBase() {
  sqlite("PRAGMA journal_mode=WAL;", SCHEMA,
    summary({ id: idOf(1), title: "Shelf review" }), summary({ id: idOf(2), folder: "/w/my%20docs" }),
    summary({ id: idOf(3), title: "a helper", parent: idOf(1) }), summary({ id: idOf(4), title: "no log" }));
  closedByAgy();
  log(1, [prompt("Where is the ISBN table?"), reply("It is BOOK_EDITIONS."), { ...reply("x"), content: undefined }], 1000);
  log(2, [prompt("Почему АБОНЕМЕНТ отменён?"), reply("Because.")], 2000);
  log(3, [prompt("isbn helper"), reply("isbn")], 3000);
}

test("the list shows title, folder, time, count and turns; a subagent and a conversation without a log are not in it", { skip: SKIP }, async () => {
  sampleBase();
  claudeLog();
  const r = await recent();
  assert.deepEqual(ids(r).sort(), [CLAUDE_ID, idOf(1), idOf(2)].sort());
  const one = r.convs.find((c) => c.id === idOf(1));
  assert.deepEqual([one.agent, one.title, one.cwd, one.at, one.first.text, one.last.map((x) => x.text)],
    [ANTIGRAVITY, "Shelf review", "/w/patrons", 1000000, "Where is the ISBN table?", ["Where is the ISBN table?", "It is BOOK_EDITIONS."]]);
  assert.equal(r.counts.get(one.path), 2);
  assert.equal(r.convs.find((c) => c.id === idOf(2)).cwd, "/w/my docs");
});

test("a row gets its project by the folder, its first prompt for a name when the base has none, and one line with the mark of its tab while its session is open", { skip: SKIP }, async () => {
  sampleBase();
  const config = { worlds: [{ id: "w1", hue: 1, projects: [{ id: "p1", name: "Docs", folder: "/w/my docs", repos: [], worktreeRoots: [] }] }] };
  const r = await recent();
  const live = new Map([[idOf(1), { tab: "tab-1", state: "idle" }]]);
  const rows = rowsOf(r.convs, { config, scope: "all", hits: r.hits, counts: r.counts, inFiles: r.inFiles, words: [], live });
  assert.deepEqual(rows.map((x) => [x.id, x.title, x.projectId, x.live?.tab ?? null, x.count]),
    [[idOf(2), "Почему АБОНЕМЕНТ отменён?", "p1", null, 2], [idOf(1), "Shelf review", null, "tab-1", 2]]);
});

test("a search finds words of the talk in any case and of the title, never of thinking, metadata or a subagent", { skip: SKIP }, async () => {
  sampleBase();
  claudeLog();
  const isbn = await search("isbn");
  assert.deepEqual(ids(isbn).sort(), [CLAUDE_ID, idOf(1)].sort());
  assert.equal(isbn.hits.get(antigravityLogPath(root, idOf(1))).match, "ISBN");
  assert.deepEqual(ids(await search("абонемент", "because")), [idOf(2)]);
  const byTitle = await search("shelf", "review");
  assert.deepEqual([ids(byTitle), byTitle.inFiles.size], [[idOf(1)], 0]);
  assert.equal((await search("hiddenword")).hits.size, 0);
});

test("the person's words are whole arguments of rg and reach neither the shell script nor the query", { skip: SKIP }, async () => {
  sampleBase();
  const words = ["$(touch", "x');--", "`id`"];
  assert.deepEqual(ids(await search(...words)), []);
  for (const c of calls.filter((x) => x.program === "sh")) assert.ok(!c.args.some((a) => words.some((w) => a.includes(w))), c.program);
  assert.ok(calls.some((c) => c.program === "rg" && c.args.includes(words[0])));
});

test("reading a base that agy has closed creates and changes nothing beside it", { skip: SKIP }, async () => {
  sampleBase();
  assert.deepEqual(baseFiles(), ["conversation_summaries.db"]);
  const before = digest();
  assert.equal((await recent()).convs.length, 2);
  assert.deepEqual([baseFiles(), digest()], [["conversation_summaries.db"], before]);
});

function openWriter(sql) {
  const child = spawn("sqlite3", [db]);
  const ready = new Promise((resolve) => { child.stdout.on("data", (d) => { if (String(d).includes("ready")) resolve(); }); });
  child.stdin.write(`${sql}\n.print ready\n`);
  return { ready, close: () => new Promise((resolve) => { child.on("close", resolve); child.stdin.end(); }) };
}

test("while agy has the base open, a conversation still only in the write-ahead log is seen, and nothing is written", { skip: SKIP }, async () => {
  sampleBase();
  log(5, [prompt("fresh one")], 5000);
  const agy = openWriter(`PRAGMA wal_autocheckpoint=0; ${summary({ id: idOf(5), title: "Fresh" })} BEGIN IMMEDIATE;`);
  try {
    await agy.ready;
    const before = digest();
    assert.ok(ids(await recent()).includes(idOf(5)));
    assert.deepEqual(digest(), before);
  } finally { await agy.close(); }
});

test("a base locked by agy gives up in time, leaves the other agents' conversations and marks the answer as not whole", { skip: SKIP }, async () => {
  sampleBase();
  claudeLog();
  const agy = openWriter(`${summary({ id: idOf(6) })} PRAGMA locking_mode=EXCLUSIVE; BEGIN EXCLUSIVE; ${summary({ id: idOf(7) })}`);
  try {
    await agy.ready;
    const r = await recent();
    assert.deepEqual([ids(r), r.failed], [[CLAUDE_ID], true]);
    assert.ok(ANTIGRAVITY_TIMEOUT_MS <= 3000);
    assert.equal(calls.find((c) => c.program === "sh").timeout, ANTIGRAVITY_TIMEOUT_MS);
  } finally { await agy.close(); }
});

test("no base, another schema, a file that is no base or no sqlite3 leave the other agents' list and search as they were", { skip: SKIP }, async () => {
  claudeLog();
  const others = async () => [ids(await recent()), ids(await search("isbn"))];
  assert.deepEqual(await others(), [[CLAUDE_ID], [CLAUDE_ID]]);
  assert.equal((await search("absent")).failed, false, "an agent that is not there is no failure");
  sqlite("CREATE TABLE something_else (id text);");
  assert.deepEqual(await others(), [[CLAUDE_ID], [CLAUDE_ID]]);
  writeFileSync(db, "not a base at all");
  assert.deepEqual(await others(), [[CLAUDE_ID], [CLAUDE_ID]]);
  const without = async (program, args, options) => { if (program === "sh") throw new Error("no shell"); return run(program, args, options); };
  assert.deepEqual(ids(await recentLogs({ run: without, read: noIndex })), [CLAUDE_ID]);
});

test("a log of broken lines gives no row and does not break the list", { skip: SKIP }, async () => {
  sampleBase();
  file(antigravityLogPath(root, idOf(1)), "{broken\n\u0000\n", 1000);
  const r = await recent();
  assert.deepEqual(rowsOf(r.convs, { config: { worlds: [] }, scope: "all", words: [] }).map((x) => x.id), [idOf(2)]);
});

test("a waiting page is read without asking the base again", { skip: SKIP }, async () => {
  sampleBase();
  const rest = [{ agent: ANTIGRAVITY, id: idOf(1), path: antigravityLogPath(root, idOf(1)), cwd: "/w/patrons", title: "Shelf review", mtime: 1000000 }];
  const r = await moreLogs({ words: [], rest, inFiles: new Set() }, { run, read: noIndex });
  assert.deepEqual(r.convs.map((c) => [c.id, c.title, c.cwd]), [[idOf(1), "Shelf review", "/w/patrons"]]);
  assert.ok(!calls.some((c) => c.program === "sh" || c.program === "sqlite3"));
});
