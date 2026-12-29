import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  LINE_CAP, HITS_PER_FILE, PAGE, SNIPPET, BEFORE_ROOM,
  queryWords, filesArgs, linesArgs, countArgs, parseLines, parseCounts,
  hitOf, keeps, conversationOf, rowsOf, previewOf, metaMatches, metaCandidateIds, META_LOOKUPS, openingArgs,
} from "../lib/history.js";
import { HISTORY_AGENTS } from "../lib/history-agents.js";

const fixtureLines = (name) => readFileSync(new URL(`./fixtures/history/${name}`, import.meta.url), "utf8").split("\n").filter(Boolean);
const CLAUDE_ID = "0b6c2f5e-1a2b-4c3d-8e9f-0a1b2c3d4e5f";
const CODEX_ID = "01a1d09b-92d2-75b1-a4e1-506e504aaf7a";
const CLAUDE_PATH = `/h/.claude/projects/-Users-a-p/${CLAUDE_ID}.jsonl`;
const CODEX_PATH = `/h/.codex/sessions/2026/11/12/rollout-2026-11-12T19-33-39-${CODEX_ID}.jsonl`;
const prompt = (text, extra = {}) => JSON.stringify({ isSidechain: false, type: "user", message: { role: "user", content: text },
  timestamp: "2026-11-14T08:00:00.000Z", cwd: "/Users/a/p", gitBranch: "main", ...extra });

const CONFIG = {
  worlds: [
    { id: "w1", name: "Work", hue: 210, projects: [
      { id: "p1", name: "Fines", folder: "/Users/a/p", repos: [], worktreeRoots: ["/Users/a/wt"] },
      { id: "p2", name: "Codex app", folder: "/Users/a/c", repos: [], worktreeRoots: [] },
    ] },
  ],
};

const claudeConv = (over = {}) => ({ ...conversationOf({ agent: "claude", path: CLAUDE_PATH, mtime: 2000, head: fixtureLines("claude-plain.jsonl"), tail: fixtureLines("claude-plain.jsonl") }), ...over });
const codexConv = (over = {}) => ({ ...conversationOf({ agent: "codex", path: CODEX_PATH, mtime: 1000, head: fixtureLines("codex-plain.jsonl"), tail: fixtureLines("codex-plain.jsonl") }), ...over });
const ctxOf = (over = {}) => ({ config: CONFIG, names: new Map(), live: new Map(), outside: new Set(), hits: new Map(), counts: new Map(),
  scope: "all", projectId: null, sideIds: new Set(), ...over });

test("the limits", () => {
  assert.deepEqual([LINE_CAP, HITS_PER_FILE, PAGE, SNIPPET], [65536, 8, 50, 160]);
});

test("the query is split into at most eight lower-cased words", () => {
  assert.deepEqual(queryWords("  AB-2052   Абонемент "), ["ab-2052", "абонемент"]);
  assert.deepEqual(queryWords("a b c d e f g h i j"), ["a", "b", "c", "d", "e", "f", "g", "h"]);
  assert.deepEqual(queryWords(""), []);
  assert.deepEqual(queryWords(null), []);
});

test("every word reaches rg as a fixed string after -e, the targets after --", () => {
  assert.deepEqual(filesArgs("$(x).*", ["/r"]), ["-l", "-i", "-F", "--no-messages", "--no-ignore", "-g", "*.jsonl", "-e", "$(x).*", "--", "/r"]);
  assert.deepEqual(countArgs("x|y", ["/f", "/g"]), ["-c", "--no-messages", "--no-ignore", "--with-filename", "-e", "x|y", "--", "/f", "/g"]);
});

test("the lines query looks for each word only after a text-turn marker, the word regex-escaped and case-free, the targets after --", () => {
  assert.deepEqual(linesArgs(["-a", "b"], ["/f"], "M|N"),
    ["--no-messages", "--no-ignore", "--with-filename", "--no-line-number", "-m", "8", "--max-columns", "65536",
      "-e", String.raw`(?:M|N).*(?i:\-a)`, "-e", "(?:M|N).*(?i:b)", "--", "/f"]);
  const words = [".*", "$(x)", "(", "[", "\\", "-x", "#&~"];
  assert.deepEqual(linesArgs(words, ["/f"], "M").filter((_, i, a) => a[i - 1] === "-e"),
    [String.raw`(?:M).*(?i:\.\*)`, String.raw`(?:M).*(?i:\$\(x\))`, String.raw`(?:M).*(?i:\()`, String.raw`(?:M).*(?i:\[)`,
      String.raw`(?:M).*(?i:\\)`, String.raw`(?:M).*(?i:\-x)`, String.raw`(?:M).*(?i:\#\&\~)`]);
});

test("a task number in a tool result line's branch is no lines match; on a text turn it matches and hitOf finds no text hit there", () => {
  const pattern = new RegExp(linesArgs(["ab-2052"], [], HISTORY_AGENTS.claude.countPattern)[9].replace("(?i:", "(?:"), "i");
  const [textTurn, , toolResult] = fixtureLines("claude-tool-only.jsonl").map((l) => l.replace('"gitBranch":"main"', '"gitBranch":"feature/AB-2052"'));
  assert.equal(pattern.test(toolResult), false);
  assert.equal(pattern.test(textTurn), true);
  assert.equal(hitOf([textTurn], ["ab-2052"], "claude"), null);
});

test("metadata matches a word in the title, stored name, task, branch or folder's last segment, not elsewhere in the path", () => {
  const conv = claudeConv({ title: "Fine column", branch: "feature/AB-2052-fines", cwd: "/Users/secret/wt-alpha" });
  const none = new Map();
  assert.equal(metaMatches(conv, none, ["column"]), true);
  assert.equal(metaMatches(conv, none, ["ab-2052"]), true);
  assert.equal(metaMatches(conv, none, ["alpha"]), true);
  assert.equal(metaMatches(conv, none, ["secret"]), false);
  assert.equal(metaMatches(conv, new Map([[CLAUDE_ID, { name: "Overdue", task: "XY-12" }]]), ["overdue"]), true);
  assert.equal(metaMatches(conv, new Map([[CLAUDE_ID, { name: "", task: "XY-12" }]]), ["xy-12"]), true);
  assert.equal(metaMatches(claudeConv({ title: null, branch: null, cwd: null }), none, ["first"]), false);
});

test("with query words, a conversation from the file chain needs a text hit or one word in its metadata; a metadata-only row has no hit", () => {
  const hit = { before: "", match: "first", after: "" };
  const convs = [claudeConv(), claudeConv({ id: "meta", path: "/m.jsonl", branch: "feature/AB-2052" }), claudeConv({ id: "none", path: "/n.jsonl" })];
  const inFiles = new Set([CLAUDE_PATH, "/m.jsonl", "/n.jsonl"]);
  const rows = rowsOf(convs, ctxOf({ words: ["ab-2052", "fines"], inFiles, hits: new Map([[CLAUDE_PATH, hit]]) }));
  assert.deepEqual(rows.map((r) => [r.id, r.hit]), [[CLAUDE_ID, hit], ["meta", null]]);
  assert.equal(rowsOf(convs, ctxOf({ words: [] })).length, 3);
});

test("outside the file chain a conversation needs every word in its metadata", () => {
  const names = new Map([["n1", { name: "Overdue fines", task: "AB-9" }], ["n2", { name: "Overdue", task: "" }]]);
  const convs = [claudeConv({ id: "n1", path: "/1.jsonl" }), claudeConv({ id: "n2", path: "/2.jsonl" })];
  const rows = rowsOf(convs, ctxOf({ words: ["overdue", "ab-9"], names, inFiles: new Set() }));
  assert.deepEqual(rows.map((r) => r.id), ["n1"]);
});

test("a mixed query, one word only in the stored name and another only in the text, is deliberately not found", () => {
  const names = new Map([[CLAUDE_ID, { name: "Overdue", task: "" }]]);
  const hit = { before: "", match: "first", after: "" };
  const ctx = ctxOf({ words: ["overdue", "first"], names, hits: new Map([[CLAUDE_PATH, hit]]), inFiles: new Set() });
  assert.deepEqual(rowsOf([claudeConv()], ctx), []);
});

test("metadata candidates: ids whose stored name and task, or Codex index title, hold every word, at most twenty", () => {
  const names = new Map([["a", { name: "Overdue fines", task: "AB-9" }], ["b", { name: "Overdue", task: "" }], ["c", { name: "x", task: "AB-9 overdue" }]]);
  const titles = new Map([["d", "Overdue for AB-9"], ["e", "AB-9 only"]]);
  assert.deepEqual(metaCandidateIds(["overdue", "ab-9"], names, titles), ["a", "c", "d"]);
  assert.deepEqual(metaCandidateIds([], names, titles), []);
  const many = new Map(Array.from({ length: 30 }, (_, i) => [`m${i}`, { name: "Overdue", task: "" }]));
  assert.equal(metaCandidateIds(["overdue"], many, new Map()).length, META_LOOKUPS);
  assert.equal(META_LOOKUPS, 20);
});

test("an Orca conversation of SDK prompts is kept and its first message found", () => {
  const sdk = (text, ts) => JSON.stringify({ isSidechain: false, promptSource: "sdk", type: "user", timestamp: ts, cwd: "/Users/a/orca/AB-2037",
    gitBranch: "AB-2037", message: { role: "user", content: [{ type: "text", text }] } });
  const lines = [sdk("check AB-2037 please", "2026-11-14T08:00:00.000Z"), sdk("and the fines", "2026-11-14T08:01:00.000Z")];
  const conv = conversationOf({ agent: "claude", path: CLAUDE_PATH, mtime: 1, head: lines, tail: lines });
  assert.equal(conv.first.text, "check AB-2037 please");
  assert.equal(keeps(conv, { sideIds: new Set() }), true);
});

test("a slash-command first message names the row /implement …", () => {
  const cmd = prompt("<command-message>implement</command-message>\n<command-name>/implement</command-name>\n<command-args>AB-2052</command-args>");
  const [row] = rowsOf([conversationOf({ agent: "claude", path: CLAUDE_PATH, mtime: 1, head: [cmd], tail: [cmd] })], ctxOf());
  assert.equal(row.title, "/implement AB-2052");
});

test("a word in a pasted text is a hit, and a pasted first prompt is the first message", () => {
  const line = prompt('<pasted_content id="7">fines for AB-2052</pasted_content>');
  assert.deepEqual(hitOf([line], ["ab-2052"], "claude"), { before: "fines for ", match: "AB-2052", after: "" });
  assert.equal(conversationOf({ agent: "claude", path: CLAUDE_PATH, mtime: 1, head: [line], tail: [line] }).first.text, "fines for AB-2052");
});

test("a match only inside a tool result gives no hit", () => {
  assert.equal(hitOf(fixtureLines("claude-tool-only.jsonl"), ["ab-2052"], "claude"), null);
});

test("the hit is the first turn holding a word, case kept", () => {
  assert.deepEqual(hitOf(fixtureLines("claude-plain.jsonl"), ["ANSWER"], "claude"), { before: "first ", match: "answer", after: "" });
  assert.deepEqual(hitOf(fixtureLines("codex-plain.jsonl"), ["question"], "codex"), { before: "codex ", match: "question", after: "" });
});

test("the hit is cut around the word and is one line; the text before the word is short so the bold word stays in view", () => {
  const longPromptLine = prompt(`${"lead words\n".repeat(40)}the Needle sits here\n${"tail words\n".repeat(40)}`);
  const hit = hitOf([longPromptLine], ["needle"], "claude");
  assert.equal(hit.match, "Needle");
  assert.ok((hit.before + hit.match + hit.after).length <= SNIPPET);
  assert.ok(hit.before.length <= BEFORE_ROOM, hit.before);
  assert.ok(hit.before.startsWith("…") && hit.before.endsWith("the "), hit.before);
  assert.ok(!hit.before.startsWith("…ead") && !hit.before.startsWith("…ords"), "cut at a word boundary");
  assert.equal(hit.after.length, SNIPPET - hit.before.length - hit.match.length);
  assert.ok(!/\n/.test(hit.before + hit.after));
  assert.equal(BEFORE_ROOM, 28);
});

test("a short text before the word is kept whole, without an ellipsis", () => {
  assert.deepEqual(hitOf([prompt("a short lead then needle and the rest")], ["needle"], "claude"),
    { before: "a short lead then ", match: "needle", after: " and the rest" });
});

test("neither edge of the cut splits an emoji's surrogate pair", () => {
  const emoji = "😀";
  const lead = emoji.repeat(30);
  const hit = hitOf([prompt(`${lead}needle${emoji.repeat(200)}`)], ["needle"], "claude");
  const whole = (s) => !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(s);
  assert.ok(whole(hit.before) && whole(hit.after), JSON.stringify(hit));
  assert.equal(hit.match, "needle");
});

test("the earliest of several words in the turn is the match", () => {
  const hit = hitOf([prompt("alpha then beta")], ["beta", "alpha"], "claude");
  assert.deepEqual(hit, { before: "", match: "alpha", after: " then beta" });
});

test("a word whose letters change length when lower-cased still cuts the right place", () => {
  const hit = hitOf([prompt("İİİ stop word")], ["word"], "claude");
  assert.deepEqual(hit, { before: "İİİ stop ", match: "word", after: "" });
});

test("a conversation takes its id, folder, title, first message and last turns from its log", () => {
  const conv = claudeConv();
  assert.equal(conv.id, CLAUDE_ID);
  assert.equal(conv.agent, "claude");
  assert.equal(conv.path, CLAUDE_PATH);
  assert.equal(conv.at, 2000);
  assert.equal(conv.cwd, "/Users/a/p");
  assert.equal(conv.branch, "feature/X-1");
  assert.equal(conv.title, null);
  assert.equal(conv.sidechain, false);
  assert.deepEqual(conv.first, { who: "you", at: Date.parse("2026-11-14T07:12:00.000Z"), text: "first question" });
  assert.deepEqual(conv.last.map((t) => t.text), ["first question", "first answer", "second question", "second answer"]);
});

const launch = (hook, cwd, gitBranch) => JSON.stringify({ parentUuid: null, isSidechain: false, type: "attachment",
  attachment: { type: "hook_success", hookName: `SessionStart:${hook}`, hookEvent: "SessionStart", exitCode: 0 },
  timestamp: "2026-11-14T07:59:00.000Z", cwd, gitBranch });
const placeOfLog = (head, tail, opening) => {
  const conv = conversationOf({ agent: "claude", path: CLAUDE_PATH, mtime: 1, head, tail, opening });
  return [conv.cwd, conv.branch];
};

test("a Claude conversation's folder is where it was launched: the agent's later cd into a subfolder does not move it", () => {
  const head = [launch("startup", "/Users/a/A", "feature/A-1"), prompt("start", { cwd: "/Users/a/A", gitBranch: "feature/A-1" })];
  const tail = [prompt("again", { cwd: "/Users/a/A/sub", gitBranch: "feature/A-2" })];
  assert.deepEqual(placeOfLog(head, tail), ["/Users/a/A", "feature/A-1"]);
  assert.deepEqual(placeOfLog([prompt("start", { cwd: "/Users/a/A", gitBranch: "feature/A-1" })], tail), ["/Users/a/A", "feature/A-1"]);
});

test("a conversation resumed in another folder takes the folder and branch of its last launch in the tail; a compact is no launch", () => {
  const head = [launch("startup", "/Users/a/A", "feature/A-1"), prompt("start", { cwd: "/Users/a/A", gitBranch: "feature/A-1" })];
  const tail = [launch("resume", "/Users/a/B", "feature/B-2"), prompt("more", { cwd: "/Users/a/B/x", gitBranch: "feature/B-3" }),
    launch("compact", "/Users/a/B/x", "feature/B-3")];
  assert.deepEqual(placeOfLog(head, tail), ["/Users/a/B", "feature/B-2"]);
  assert.deepEqual(placeOfLog(head, ['{"cut off']), ["/Users/a/A", "feature/A-1"]);
});

test("an agent that last cd'd under /tmp leaves its conversation in its own folder and kept", () => {
  const head = [prompt("start", { cwd: "/Users/a/A" })];
  const tail = [prompt("again", { cwd: "/tmp/x" }), JSON.stringify({ isSidechain: false, type: "assistant", cwd: "/tmp/x",
    message: { role: "assistant", content: [{ type: "text", text: "done" }] } })];
  const conv = conversationOf({ agent: "claude", path: CLAUDE_PATH, mtime: 1, head, tail });
  assert.equal(conv.cwd, "/Users/a/A");
  assert.equal(keeps(conv, { sideIds: new Set() }), true);
});

test("a Codex conversation's head gives its id, folder and branch", () => {
  const conv = codexConv();
  assert.equal(conv.id, CODEX_ID);
  assert.equal(conv.cwd, "/Users/a/c");
  assert.equal(conv.branch, "feature/Y-2");
  assert.equal(conv.first.text, "codex question");
});

test("kept: a plain conversation. Dropped: a sidechain, a side branch, a temp folder, no human message", () => {
  const ctx = { sideIds: new Set() };
  assert.equal(keeps(claudeConv(), ctx), true);
  assert.equal(keeps(claudeConv({ sidechain: true }), ctx), false);
  assert.equal(keeps(claudeConv(), { sideIds: new Set([CLAUDE_ID]) }), false);
  for (const cwd of ["/private/tmp/x", "/tmp", "/var/folders/ab/T", "/private/var/folders/x", null]) assert.equal(keeps(claudeConv({ cwd }), ctx), false, String(cwd));
  assert.equal(keeps(claudeConv({ cwd: "/tmpfiles/x" }), ctx), true);
  assert.equal(keeps(claudeConv({ first: null, last: [{ who: "agent", at: 1, text: "only the agent" }] }), ctx), false);
  const toolOnly = conversationOf({ agent: "claude", path: CLAUDE_PATH, mtime: 1, head: [fixtureLines("claude-plain.jsonl")[1]], tail: [] });
  assert.equal(keeps(toolOnly, ctx), false);
});

const snapshot = (n) => JSON.stringify({ type: "file-history-snapshot", messageId: `m${n}`, snapshot: { trackedFileBackups: {} } });

test("a head of snapshots only takes its first message and folder from the opening lines the person marker found", () => {
  const head = [snapshot(1), snapshot(2)];
  const tail = [prompt("later words", { cwd: "/Users/a/A/sub" })];
  const conv = conversationOf({ agent: "claude", path: CLAUDE_PATH, mtime: 1, head, tail,
    opening: [prompt("the first words", { cwd: "/Users/a/A", gitBranch: "feature/A-1" })] });
  assert.equal(conv.first.text, "the first words");
  assert.deepEqual([conv.cwd, conv.branch], ["/Users/a/A", "feature/A-1"]);
  assert.equal(keeps(conv, { sideIds: new Set() }), true);
});

test("a long head with no opening found is still kept when the tail has the person's turn; its row is named by that turn", () => {
  const conv = conversationOf({ agent: "claude", path: CLAUDE_PATH, mtime: 1, head: [snapshot(1)], tail: [prompt("later words")] });
  assert.equal(conv.first, null);
  assert.equal(keeps(conv, { sideIds: new Set() }), true);
  assert.equal(rowsOf([conv], ctxOf())[0].title, "later words");
});

test("the opening lookup asks rg for the first few person lines of one file, the pattern after -e, the file after --", () => {
  assert.deepEqual(openingArgs("P", "/f.jsonl"),
    ["--no-messages", "--no-ignore", "-m", String(HITS_PER_FILE), "--max-columns", String(LINE_CAP), "-e", "P", "--", "/f.jsonl"]);
});

test("rows are newest first, carry the stored name before the agent's title before the first message", () => {
  const long = `${"x".repeat(100)}`;
  const convs = [codexConv(), claudeConv(), claudeConv({ id: "c2", at: 3000, title: "agent title" }), claudeConv({ id: "c3", at: 500, first: { who: "you", at: 1, text: long } })];
  const names = new Map([[CODEX_ID, { name: "stored name", task: "AB-1" }]]);
  const rows = rowsOf(convs, ctxOf({ names }));
  assert.deepEqual(rows.map((r) => r.id), ["c2", CLAUDE_ID, CODEX_ID, "c3"]);
  assert.deepEqual(rows.map((r) => r.title), ["agent title", "first question", "stored name", "x".repeat(80)]);
  assert.equal(rows[2].task, "AB-1");
  assert.equal(rows[1].task, null);
});

test("a row carries its place, its world's hue, the count, the hit and the agent's last words", () => {
  const hit = { before: "", match: "first", after: " question" };
  const [row] = rowsOf([claudeConv({ branch: "feature/AB-2052-fines" })], ctxOf({ hits: new Map([[CLAUDE_PATH, hit]]), counts: new Map([[CLAUDE_PATH, 4]]) }));
  assert.deepEqual(row, {
    id: CLAUDE_ID, agent: "claude", path: CLAUDE_PATH, title: "first question", at: 2000, cwd: "/Users/a/p",
    projectId: "p1", worldId: "w1", hue: 210, projectName: "Fines", task: "AB-2052", count: 4, hit, lastWords: "second answer", live: null, outside: false,
  });
  const [other] = rowsOf([claudeConv({ cwd: "/Users/z" })], ctxOf());
  assert.deepEqual([other.projectId, other.worldId, other.hue, other.projectName, other.count, other.hit], [null, null, null, null, null, null]);
});

test("rows drop what keeps drops and show every conversation they are given, newest first: the pages limit the reading, not the list", () => {
  const many = Array.from({ length: PAGE * 2 + 5 }, (_, i) => claudeConv({ id: `c${i}`, at: i }));
  assert.equal(rowsOf(many, ctxOf()).length, PAGE * 2 + 5);
  assert.equal(rowsOf(many, ctxOf()).at(0).id, `c${PAGE * 2 + 4}`);
  assert.deepEqual(rowsOf([claudeConv({ sidechain: true }), claudeConv({ id: "s", cwd: "/tmp/x" })], ctxOf()), []);
  assert.deepEqual(rowsOf([claudeConv()], ctxOf({ sideIds: new Set([CLAUDE_ID]) })), []);
});

test("two logs with one session id give one row, the newer log's", () => {
  const rows = rowsOf([claudeConv({ path: "/old.jsonl", at: 1000 }), claudeConv({ path: "/new.jsonl", at: 3000 }), claudeConv({ path: "/mid.jsonl", at: 2000 })], ctxOf());
  assert.deepEqual(rows.map((r) => [r.id, r.path]), [[CLAUDE_ID, "/new.jsonl"]]);
});

test("scope one keeps only the project's rows; a folder under worktreeRoots belongs to the project", () => {
  const convs = [claudeConv(), claudeConv({ id: "wt", cwd: "/Users/a/wt/feature-x" }), codexConv()];
  const rows = rowsOf(convs, ctxOf({ scope: "one", projectId: "p1" }));
  assert.deepEqual(rows.map((r) => r.id), [CLAUDE_ID, "wt"]);
  assert.equal(rowsOf(convs, ctxOf({ scope: "all", projectId: "p1" })).length, 3);
});

test("a row whose id is live carries the tab; one in the outside set is marked outside", () => {
  const live = new Map([[CLAUDE_ID, { tab: "t1", state: "idle" }]]);
  const rows = rowsOf([claudeConv(), codexConv()], ctxOf({ live, outside: new Set([CODEX_ID]) }));
  assert.deepEqual(rows[0].live, { tab: "t1", state: "idle" });
  assert.equal(rows[0].outside, false);
  assert.equal(rows[1].live, null);
  assert.equal(rows[1].outside, true);
});

test("the preview cannot resume when the folder is gone or the conversation is live", () => {
  const conv = claudeConv();
  const [row] = rowsOf([conv], ctxOf());
  assert.deepEqual(previewOf(row, conv, { folderExists: true }), {
    branch: "feature/X-1", folder: "/Users/a/p", day: 2000, first: conv.first, last: conv.last, canResume: true, live: null, outside: false,
  });
  assert.equal(previewOf(row, conv, { folderExists: false }).canResume, false);
  assert.equal(previewOf({ ...row, live: { tab: "t1", state: "idle" } }, conv, { folderExists: true }).canResume, false);
  assert.equal(previewOf({ ...row, outside: true }, conv, { folderExists: true }).outside, true);
});

test("parseLines groups rg output by file; a path with a colon in a later column is not split", () => {
  const odd = "/h/.claude/projects/-Users-a:b/x.jsonl";
  const out = [
    `${CLAUDE_PATH}:{"type":"user","message":{"content":"a:b"}}`,
    `${odd}:{"k":"v"}`,
    `${CLAUDE_PATH}:{"type":"assistant"}`,
    "",
    "garbage without a log name",
  ].join("\n");
  const lines = parseLines(out);
  assert.deepEqual([...lines.keys()], [CLAUDE_PATH, odd]);
  assert.deepEqual(lines.get(CLAUDE_PATH), ['{"type":"user","message":{"content":"a:b"}}', '{"type":"assistant"}']);
  assert.deepEqual(lines.get(odd), ['{"k":"v"}']);
  assert.equal(parseLines("").size, 0);
});

test("parseCounts reads one count per file", () => {
  const counts = parseCounts(`${CLAUDE_PATH}:12\n/h/a:b/x.jsonl:3\nnot a count\n`);
  assert.deepEqual([...counts.entries()], [[CLAUDE_PATH, 12], ["/h/a:b/x.jsonl", 3]]);
  assert.equal(parseCounts(null).size, 0);
});

test("a resume's worktree branch: a task key gives the branch a task's start gives; else the name's slug is left to the window; else history-<first 8 of the id>", async () => {
  const { resumeBranch } = await import("../lib/history.js");
  const { branchFor, LIMITS } = await import("../lib/tasks-start.js");
  const id = "0b6e4f1a-2c3d-4e5f-8a9b-1c2d3e4f5a6b";
  assert.equal(resumeBranch({ task: "AB-7", name: "Лимиты выдачи книг", id }), branchFor("AB-7", "Лимиты выдачи книг"));
  assert.equal(resumeBranch({ task: "AB-7", name: "Loan limits", id }), "feature/AB-7-loan-limits");
  assert.equal(resumeBranch({ task: null, name: "Лимиты выдачи книг", id }), "history-0b6e4f1a");
  assert.equal(resumeBranch({ task: null, name: null, id }), "history-0b6e4f1a");
  assert.equal(resumeBranch({ task: null, name: "Loan limits", id }), null, "the window's own default: the name's slug");
  assert.equal(resumeBranch({ task: "#12", name: "Loan limits", id }), "12-loan-limits", "a GitHub key, as the start flow");
  assert.equal(resumeBranch({ task: "поправить лимиты", name: "Лимиты выдачи книг", id }), "history-0b6e4f1a", "free text is no key");
  assert.equal(resumeBranch({ task: "fix the limits", name: "Loan limits", id }), null, "free text with a Latin name: the name's slug");
  assert.equal(resumeBranch({ task: `AB-7${" ".repeat(LIMITS.task)}`, name: "Лимиты", id }), "history-0b6e4f1a",
    "a task over the prefill's limit shows no task, so it gives no branch");
});
