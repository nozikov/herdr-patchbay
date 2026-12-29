import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { HISTORY_AGENTS, FILE_AGENTS, agentOfPath, resumeOf } from "../lib/history-agents.js";
import { conversationOf, hitOf } from "../lib/history.js";
import { OPENCODE, LAST_TURNS, TURN_CHARS, opencodePath, candidatesSql, pageSql, candidatesOf, pageOf } from "../lib/history-opencode.js";

const fixtureLines = (name) => readFileSync(new URL(`./fixtures/history/${name}`, import.meta.url), "utf8").split("\n").filter(Boolean);
const { pi, opencode } = HISTORY_AGENTS;
const PI_ID = "01a1d38e-d0da-7752-812b-d7823cd6c2ff";
const PI_PATH = `/h/.pi/agent/sessions/--Users-a-p--/2026-11-13T06-18-34-587Z_${PI_ID}.jsonl`;
const PI_LINES = fixtureLines("pi-plain.jsonl");
const DIRS = { claudeDir: "/h/.claude/projects", codexDir: "/h/.codex/sessions", piDir: "/h/.pi/agent/sessions" };
const matching = (pattern) => PI_LINES.map((l, i) => (new RegExp(pattern).test(l) ? i : -1)).filter((i) => i >= 0);

test("a Pi prompt is the person's turn and a text reply the agent's; the system text, a thinking or tool-call reply and a tool result are not turns", () => {
  assert.deepEqual(PI_LINES.map((l) => pi.turnOf(l)?.who ?? null), [null, null, null, "you", null, null, "agent"]);
  assert.deepEqual(pi.turnOf(PI_LINES[3]), { who: "you", at: Date.parse("2026-11-13T06:18:41.231Z"), text: "Where is the ISBN table?" });
  assert.equal(pi.turnOf(PI_LINES[6]).text, "The ISBN table is BOOK_EDITIONS.");
  assert.equal(pi.turnOf("{broken"), null);
});

test("a Pi log is a conversation: its id is the uuid of the file name, its folder the session record's", () => {
  const conv = conversationOf({ agent: "pi", path: PI_PATH, mtime: 5000, head: PI_LINES, tail: PI_LINES });
  assert.deepEqual([conv.id, conv.agent, conv.cwd, conv.branch, conv.title, conv.sidechain, conv.at], [PI_ID, "pi", "/Users/a/p", null, null, false, 5000]);
  assert.equal(conv.first.text, "Where is the ISBN table?");
  assert.deepEqual(conv.last.map((x) => x.who), ["you", "agent"]);
  assert.equal(pi.idOf("/h/.pi/agent/sessions/--x--/notes.jsonl"), null);
});

test("Pi's markers: the count marker sees prompts and replies, never the system text or a tool result; the person marker only the prompt", () => {
  assert.deepEqual(matching(pi.countPattern), [3, 4, 6]);
  assert.deepEqual(matching(pi.personPattern), [3]);
  assert.equal(hitOf([PI_LINES[4], PI_LINES[6]], ["isbn"], "pi").match, "ISBN");
  assert.equal(hitOf([PI_LINES[4]], ["isbn"], "pi"), null, "a word only in the agent's thinking is no hit");
});

test("the agents kept in files are Claude, Codex and Pi; OpenCode keeps a base and has no folder to list", () => {
  assert.deepEqual(FILE_AGENTS.map((a) => a.key), ["claude", "codex", "pi"]);
  assert.deepEqual(pi.roots(DIRS), ["/h/.pi/agent/sessions"]);
  assert.deepEqual(pi.findArgs("/r"), ["/r", "-type", "f", "-name", "*.jsonl"]);
  assert.equal(agentOfPath(PI_PATH, DIRS), "pi");
  assert.equal(agentOfPath(opencodePath("ses_1"), DIRS), null);
  assert.equal(opencode.findArgs, undefined);
});

test("Pi and OpenCode resume by --session, and their ids pass the resume guard", () => {
  assert.deepEqual(pi.resumeArgv(["pi"], [], PI_ID), ["pi", "--session", PI_ID]);
  assert.deepEqual(opencode.resumeArgv(["opencode"], [], "ses_e2c4c681effeLeit614hBTCtzW"), ["opencode", "--session", "ses_e2c4c681effeLeit614hBTCtzW"]);
  assert.deepEqual(resumeOf({ agent: "opencode", id: "ses_e2c4c681effeLeit614hBTCtzW" }), { agent: "opencode", id: "ses_e2c4c681effeLeit614hBTCtzW" });
  assert.deepEqual(resumeOf({ agent: "pi", id: PI_ID }), { agent: "pi", id: PI_ID });
});

test("with no words every root OpenCode session is a candidate", () => {
  assert.equal(candidatesSql([]), "SELECT s.id AS id, s.time_updated AS updated, 0 AS inText FROM session s WHERE s.parent_id IS NULL;");
});

test("a word reaches the OpenCode query only as a quoted SQL string: a quote in it is doubled", () => {
  const sql = candidatesSql(["o'brien"]);
  assert.ok(sql.includes("'o''brien'") && sql.includes("'O''BRIEN'") && sql.includes("'O''brien'"));
  assert.ok(!/[^']'brien/.test(sql.replaceAll("''", "")));
});

test("a stored-name candidate reaches the OpenCode query by id; an id that is no session id never does", () => {
  const sql = candidatesSql(["fines"], ["ses_abc", "x'; DROP TABLE session; --", "t-claude-1"]);
  assert.ok(sql.includes("OR s.id IN ('ses_abc')"));
  assert.ok(!sql.includes("DROP"));
  assert.ok(!candidatesSql(["fines"], ["bad id"]).includes(" IN ("));
});

test("candidates are read from sqlite's JSON; a broken answer or a row without an id or a time gives none", () => {
  const rows = [{ id: "ses_1", updated: 2000, inText: 1 }, { id: "ses_2", updated: 1000, inText: 0 }, { id: "ses_3" }, { updated: 5 }, null];
  assert.deepEqual(candidatesOf(JSON.stringify(rows)), [
    { agent: OPENCODE, id: "ses_1", path: "opencode:ses_1", mtime: 2000, inText: true },
    { agent: OPENCODE, id: "ses_2", path: "opencode:ses_2", mtime: 1000, inText: false },
  ]);
  assert.deepEqual(candidatesOf("[{"), []);
  assert.deepEqual(candidatesOf(""), []);
  assert.deepEqual(candidatesOf('{"id":"ses_1"}'), []);
});

const LOG = { agent: OPENCODE, id: "ses_1", path: "opencode:ses_1", mtime: 9000 };
const pageRow = (over) => ({ id: "ses_1", title: "ISBN review", cwd: "/w/patrons", role: "assistant", at: 100, back: 1, total: 3, opening: 0, near: null, text: "", ...over });

test("a page of OpenCode rows is a conversation with its first prompt, latest turns, count and hit", () => {
  const rows = [
    pageRow({ role: "user", at: 100, back: 3, opening: 1, text: "Where is the ISBN table?" }),
    pageRow({ at: 200, back: 2, text: " It is BOOK_EDITIONS. ", near: "It is BOOK_EDITIONS." }),
    pageRow({ role: "user", at: 300, back: 1, text: "<system-reminder>injected</system-reminder>" }),
  ];
  const page = pageOf(JSON.stringify(rows), [LOG, { ...LOG, id: "ses_none", path: "opencode:ses_none" }], ["book_editions"]);
  assert.deepEqual(page.convs, [{ id: "ses_1", agent: OPENCODE, path: "opencode:ses_1", at: 9000, cwd: "/w/patrons", branch: null, title: "ISBN review",
    sidechain: false, first: { who: "you", at: 100, text: "Where is the ISBN table?" },
    last: [{ who: "you", at: 100, text: "Where is the ISBN table?" }, { who: "agent", at: 200, text: "It is BOOK_EDITIONS." }] }]);
  assert.deepEqual([...page.counts], [["opencode:ses_1", 3]]);
  assert.equal(page.hits.get("opencode:ses_1").match, "BOOK_EDITIONS");
});

test("OpenCode's placeholder title «New session - date» is no title, so the first prompt names the row", () => {
  const rows = [pageRow({ role: "user", opening: 1, title: "New session - 2026-11-13T07:02:31.900Z", text: "ping" })];
  assert.equal(pageOf(JSON.stringify(rows), [LOG], []).convs[0].title, null);
});

const SQLITE_MISSING = spawnSync("sqlite3", ["-version"]).status !== 0;
const SCHEMA = [
  "CREATE TABLE session (id text PRIMARY KEY, parent_id text, directory text NOT NULL, title text NOT NULL, time_updated integer NOT NULL);",
  "CREATE TABLE message (id text PRIMARY KEY, session_id text NOT NULL, data text NOT NULL);",
  "CREATE TABLE part (id text PRIMARY KEY, message_id text NOT NULL, session_id text NOT NULL, time_created integer NOT NULL, data text NOT NULL);",
];
const sqlText = (v) => `'${String(v).replaceAll("'", "''")}'`;
const session = (id, title, updated, parent = null) => `INSERT INTO session VALUES (${sqlText(id)}, ${parent ? sqlText(parent) : "NULL"}, '/w/patrons', ${sqlText(title)}, ${updated});`;
const message = (id, sid, role) => `INSERT INTO message VALUES (${sqlText(id)}, ${sqlText(sid)}, ${sqlText(JSON.stringify({ role }))});`;
const part = (id, mid, sid, at, data) => `INSERT INTO part VALUES (${sqlText(id)}, ${sqlText(mid)}, ${sqlText(sid)}, ${at}, ${sqlText(JSON.stringify(data))});`;
const said = (n, sid, role, text, extra = {}) => [message(`m${sid}${n}`, sid, role), part(`p${sid}${n}`, `m${sid}${n}`, sid, n, { type: "text", text, ...extra })];

function baseWith(statements) {
  const dir = mkdtempSync(join(tmpdir(), "pb-opencode-"));
  const db = join(dir, "opencode.db");
  const made = spawnSync("sqlite3", [db, [...SCHEMA, ...statements].join("\n")], { encoding: "utf8" });
  assert.equal(made.status, 0, made.stderr);
  const ask = (sql) => {
    const r = spawnSync("sqlite3", ["-readonly", "-json", db, sql], { encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  return { ask, drop: () => rmSync(dir, { recursive: true }) };
}

test("sqlite runs both OpenCode queries: words match in any letter case, Cyrillic too, in the text or in the title, never in a tool part or a child session", { skip: SQLITE_MISSING }, () => {
  const base = baseWith([
    session("ses_a", "Shelf review", 3000), session("ses_b", "Абонемент в Дубне", 2000), session("ses_c", "Other", 1000), session("ses_kid", "kid", 500, "ses_a"),
    ...said(1, "ses_a", "user", "Почему АБОНЕМЕНТ отменён?"), ...said(2, "ses_a", "assistant", "It's the O'Brien ISBN."),
    message("mt", "ses_a", "assistant"), part("pt", "mt", "ses_a", 3, { type: "tool", text: "secretword" }),
    ...said(1, "ses_b", "user", "ping"), ...said(1, "ses_c", "user", "nothing here"), ...said(1, "ses_kid", "user", "абонемент"),
  ]);
  try {
    const found = (words) => candidatesOf(base.ask(candidatesSql(words))).map((l) => [l.id, l.inText]);
    assert.deepEqual(found([]).map(([id]) => id).sort(), ["ses_a", "ses_b", "ses_c"]);
    assert.deepEqual(found(["абонемент"]).sort(), [["ses_a", true], ["ses_b", false]]);
    assert.deepEqual(found(["o'brien", "isbn"]), [["ses_a", true]]);
    assert.deepEqual(found(["secretword"]), []);
    const logs = candidatesOf(base.ask(candidatesSql(["абонемент"])));
    const page = pageOf(base.ask(pageSql(logs.map((l) => l.id), ["абонемент"])), logs, ["абонемент"]);
    assert.deepEqual(page.convs.map((c) => [c.id, c.title, c.first.text, c.last.length]).sort(),
      [["ses_a", "Shelf review", "Почему АБОНЕМЕНТ отменён?", 2], ["ses_b", "Абонемент в Дубне", "ping", 1]]);
    assert.deepEqual([...page.hits].map(([path, hit]) => [path, hit.match]), [["opencode:ses_a", "АБОНЕМЕНТ"]]);
    assert.deepEqual([...page.counts].sort(), [["opencode:ses_a", 2], ["opencode:ses_b", 1]]);
  } finally { base.drop(); }
});

test("a long OpenCode conversation gives its first prompt, only the latest turns and a hit cut near the word, each turn capped", { skip: SQLITE_MISSING }, () => {
  const long = `${"x".repeat(TURN_CHARS + 500)} needle tail`;
  const turns = Array.from({ length: LAST_TURNS + 4 }, (_, i) => said(i + 2, "ses_a", i % 2 ? "user" : "assistant", `turn ${i + 2}`)).flat();
  const base = baseWith([session("ses_a", "Long", 3000), ...said(1, "ses_a", "user", "the opening"), ...turns, ...said(99, "ses_a", "assistant", long)]);
  try {
    const logs = candidatesOf(base.ask(candidatesSql(["needle"])));
    const [conv] = pageOf(base.ask(pageSql(["ses_a"], ["needle"])), logs, ["needle"]).convs;
    assert.equal(conv.first.text, "the opening");
    assert.equal(conv.last.length, LAST_TURNS);
    assert.equal(conv.last.at(-1).text.length, TURN_CHARS);
    const page = pageOf(base.ask(pageSql(["ses_a"], ["needle"])), logs, ["needle"]);
    assert.deepEqual([page.hits.get("opencode:ses_a").match, page.counts.get("opencode:ses_a")], ["needle", LAST_TURNS + 6]);
  } finally { base.drop(); }
});
