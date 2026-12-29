import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { HISTORY_AGENTS, FILE_AGENTS, LOG_AGENTS } from "../lib/history-agents.js";
import { conversationOf, hitOf, resumePlan } from "../lib/history.js";
import { ANTIGRAVITY, LIST_SQL, antigravityLogPath, listedOf, namedOf } from "../lib/history-antigravity.js";

const { antigravity } = HISTORY_AGENTS;
const LINES = readFileSync(new URL("./fixtures/antigravity/basic.jsonl", import.meta.url), "utf8").split("\n").filter(Boolean);
const ROOT = "/h/.gemini/antigravity-cli";
const ID = "97664357-4850-40b5-b284-d6bbbc1db3ba";
const OTHER = "e33381bd-2e4f-4731-9f0b-edb64271987b";
const PATH = `${ROOT}/brain/${ID}/.system_generated/logs/transcript_full.jsonl`;
const matching = (pattern) => LINES.map((l, i) => (new RegExp(pattern).test(l) ? i : -1)).filter((i) => i >= 0);
const row = (over) => ({ id: ID, title: "Shelf review", folders: '["file:///w/patrons"]', ...over });
const listed = (...rows) => listedOf(JSON.stringify(rows), ROOT);

test("the person's typed words and the agent's reply are turns; metadata, tools, thinking, system and error records are not", () => {
  assert.deepEqual(LINES.map((l) => antigravity.turnOf(l)?.who ?? null).slice(0, 7), ["you", null, null, null, null, null, "agent"]);
  assert.deepEqual(antigravity.turnOf(LINES[0]), { who: "you", at: Date.parse("2026-12-22T06:00:00Z"), text: "Where is the ISBN table?" });
  assert.equal(antigravity.turnOf(LINES[6]).text, "The ISBN table is BOOK_EDITIONS.");
  assert.equal(antigravity.turnOf("{broken"), null);
});

test("the count marker sees prompts and replies with words, never a reply of tool calls only; the person marker only prompts", () => {
  assert.deepEqual(matching(antigravity.countPattern), [0, 6, 7]);
  assert.deepEqual(matching(antigravity.personPattern), [0, 7]);
  assert.equal(hitOf([LINES[1], LINES[6]], ["editions"], ANTIGRAVITY).match, "EDITIONS");
  assert.equal(hitOf([LINES[0]], ["current"], ANTIGRAVITY), null, "a word only in the metadata is no hit");
});

test("a listed conversation keeps the base's title and folder and gets the path of its log", () => {
  assert.deepEqual(listed(row()), [{ agent: ANTIGRAVITY, id: ID, path: PATH, cwd: "/w/patrons", title: "Shelf review" }]);
  assert.equal(antigravityLogPath(ROOT, ID), PATH);
  assert.equal(antigravity.idOf(PATH), ID);
  assert.equal(antigravity.idOf("/h/notes.jsonl"), null);
});

test("a folder address is decoded, the first folder of several is taken, an empty title is no title", () => {
  assert.equal(listed(row({ folders: '["file:///w/my%20docs/%D0%B0","file:///w/b"]' }))[0].cwd, "/w/my docs/а");
  assert.equal(listed(row({ title: "" }))[0].title, null);
});

test("a row without a readable folder or a conversation id is left out and does not spoil the others", () => {
  const bad = [row({ folders: "" }), row({ folders: "[]" }), row({ folders: '["https://x.test/a"]' }), row({ folders: '["file:///%E0%A4%A"]' }),
    row({ folders: null }), row({ id: "../../etc" }), row({ id: 7 }), null];
  assert.deepEqual(listed(...bad, row({ id: OTHER })).map((l) => l.id), [OTHER]);
});

test("a broken answer lists nothing", () => {
  for (const text of ["", "[{", '{"id":1}', "Error: no such table"]) assert.deepEqual(listedOf(text, ROOT), []);
});

test("words of the title or a stored name's id pick a listed conversation without its text", () => {
  const all = listed(row(), row({ id: OTHER, title: "Other" }));
  assert.deepEqual(namedOf(all, ["shelf", "review"], new Map()).map((l) => l.id), [ID]);
  assert.deepEqual(namedOf(all, ["fines"], new Map([[OTHER, { name: "Fines table", task: "" }]])).map((l) => l.id), [OTHER]);
  assert.deepEqual(namedOf(all, ["nothing"], new Map()), []);
});

test("the base is asked one constant question that leaves subagents out", () => {
  assert.match(LIST_SQL, /^SELECT .*parent_conversation_id/s);
  assert.doesNotMatch(LIST_SQL, /INSERT|UPDATE|DELETE|PRAGMA|ATTACH/i);
});

test("Antigravity's logs are read like Claude's, Codex's and Pi's but are listed by its base, not by a folder", () => {
  assert.deepEqual(LOG_AGENTS.map((a) => a.key), ["claude", "codex", "pi", "antigravity"]);
  assert.deepEqual(FILE_AGENTS.map((a) => a.key), ["claude", "codex", "pi"]);
  const conv = conversationOf({ agent: ANTIGRAVITY, path: PATH, mtime: 5000, head: LINES, tail: LINES });
  assert.deepEqual([conv.id, conv.agent, conv.at, conv.sidechain, conv.first.text], [ID, ANTIGRAVITY, 5000, false, "Where is the ISBN table?"]);
});

test("a conversation goes on by --conversation in its own folder under its name and project", () => {
  const programs = [{ key: "antigravity", name: "Antigravity", installed: true, run: ["agy"] }];
  const plan = resumePlan({ agent: ANTIGRAVITY, id: ID, cwd: "/w/patrons", name: "Shelf review", projectId: "p1" }, null, programs);
  assert.equal(plan.cwd, "/w/patrons");
  assert.deepEqual([plan.agentArgv[0], ...plan.agentArgv.slice(-2)], ["agy", "--conversation", ID]);
  assert.deepEqual([plan.record.name, plan.record.projectId], ["Shelf review", "p1"]);
  assert.deepEqual(resumePlan({ agent: ANTIGRAVITY, id: ID }, null, []), { error: "no-agent" });
});
