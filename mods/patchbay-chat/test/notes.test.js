import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LOG } from "../log-script.js";
import { Conversation, turnEnds } from "../conversation.js";
import { LogTail } from "../tail.js";
import { readReply } from "../log-reply.js";
import { workFolds, answersOf } from "../turns.js";
import { marksOf } from "../marks.js";
import { hitsOf } from "../find.js";
import { readTexts } from "../whole-log.js";
import { parseClaudeLog } from "../../patchbay/lib/claude-log.js";
import { parseCodexLog } from "../../patchbay/lib/codex-log.js";
import { parsePiLog } from "../../patchbay/lib/pi-log.js";
import { chat, chatOf } from "./rows-snapshot.mjs";

const T0 = Date.UTC(2026, 11, 28, 9);
const at = (s) => new Date(T0 + s * 1000).toISOString();
const SAID = "The message could be lost while the list loads. Fixing that now.";
const LONGEST_NARRATION = 411;
const words = (n) => `${"word ".repeat(Math.ceil(n / 5)).slice(0, n - 1)}.`;

const asked = (s, text) => ({ parentUuid: null, isSidechain: false, type: "user", message: { role: "user", content: text }, uuid: `u${s}`, timestamp: at(s) });
const wrote = (s, block, stop = "tool_use", more = {}) => ({ parentUuid: null, isSidechain: false,
  message: { model: "claude-opus-5-6", id: `m${s}`, type: "message", role: "assistant", content: [block], stop_reason: stop, usage: { output_tokens: 10 } },
  type: "assistant", uuid: `a${s}`, timestamp: at(s), ...more });
const thinking = (s, text, ms, signature = "c2ln") => wrote(s, { type: "thinking", thinking: text, signature }, "tool_use", ms ? { thinkingDurationMs: ms } : {});
const ran = (s, id) => wrote(s, { type: "tool_use", id, name: "Bash", input: { command: "npm test" } });
const answered = (s, text) => wrote(s, { type: "text", text }, "end_turn");

const STEP_BYTES = 1000;
function read(kind, recs) {
  const c = new Conversation(kind);
  c.feed(recs.map((r, i) => ({ off: i * STEP_BYTES, kind: "line", data: JSON.stringify(r) })));
  return c;
}
const shape = (c) => c.items.map((x) => (x.note ? "note" : x.kind));
const notesOf = (c) => c.items.filter((x) => x.note).map((x) => x.text);
const TURN = [asked(0, "Check it"), ran(1, "t1"), ran(2, "t2"), thinking(3, SAID, 2), ran(4, "t3"), answered(9, "Fixed.")];

test("a thought Claude wrote in words stands in its place and splits the commands before it from those after it", () => {
  const c = read("claude", TURN);
  assert.deepEqual(shape(c), ["user", "tools", "note", "tools", "agent"]);
  assert.deepEqual(notesOf(c), [SAID]);
  assert.deepEqual(c.items.filter((x) => x.kind === "tools").map((x) => x.steps.length), [2, 1], "and no step about its two milliseconds");
  assert.equal(c.items[2].at, T0 + 3000);
});

test("a hidden or redacted thought draws nothing and splits nothing; how long it took stays a step", () => {
  const redacted = wrote(4, { type: "redacted_thinking", data: "x" });
  const c = read("claude", [asked(0, "Check it"), ran(1, "t1"), thinking(2, "", 0), thinking(3, " \n", 7000), redacted, ran(5, "t2")]);
  assert.deepEqual(shape(c), ["user", "tools"]);
  assert.deepEqual(c.items[1].steps.map((s) => s.kind), ["run", "think", "run"]);
});

test("several thoughts and words in one record keep their order and get ids of their own", () => {
  const rec = wrote(1, null);
  rec.message.content = [{ type: "thinking", thinking: "First." }, { type: "text", text: "Said." }, { type: "thinking", thinking: "Second." }];
  const c = read("claude", [asked(0, "Check it"), rec]);
  assert.deepEqual(c.items.slice(1).map((x) => x.text), ["First.", "Said.", "Second."]);
  assert.equal(new Set(c.items.map((x) => x.id)).size, 4);
});

test("a line of how long it thought is not shown beside a thought that is shown, whichever comes first", () => {
  const c = chat({ conv: read("claude", [asked(0, "Check it"), thinking(1, "", 7000), thinking(2, SAID, 2), thinking(3, "", 9000)]) });
  assert.deepEqual(c.rows().filter((r) => r.kind === "tools"), []);
  const alone = chat({ conv: read("claude", [asked(0, "Check it"), thinking(1, "", 7000)]) });
  assert.equal(alone.rows().filter((r) => r.kind === "tools").length, 1);
});

test("a thought is never the turn's answer: not when it comes last, not for the marks, not for the fold", () => {
  const items = read("claude", [...TURN, thinking(10, "One more look.", 2)]).items;
  const answer = items.find((x) => x.text === "Fixed.");
  assert.deepEqual([...answersOf(items, false)], [answer.id]);
  const [fold] = workFolds(items, false);
  assert.equal(fold.id, `w:${answer.id}`);
  assert.deepEqual([...fold.hidden], items.slice(1, 4).map((x) => x.id), "a thought before the answer folds away with the work");
  const next = [...items, { kind: "user", id: "u99", text: "Next" }];
  assert.equal(marksOf(next)[0].answer, "Fixed.");
  const cut = read("claude", TURN.slice(0, 4)).items;
  assert.deepEqual([[...answersOf(cut, false)], workFolds(cut, false)], [[], []], "a turn cut short at a thought has no answer");
});

test("the turn's time and the working line are as they were: it thinks after a thought, runs after a call", () => {
  const c = read("claude", TURN);
  assert.deepEqual([...turnEnds(c, "idle").values()].map((e) => e.ms), [9000]);
  assert.deepEqual(read("claude", TURN.slice(0, 4)).doing?.key, "doing.run", "a call still open says more");
  assert.deepEqual(read("claude", [asked(0, "Check it"), thinking(1, SAID, 2)]).doing, { key: "doing.thinking" });
});

const rowsOf = (text, over = {}) => chatOfNote(text, over).rows();
function chatOfNote(text, over) {
  const c = chatOf([{ kind: "user", id: "u0", text: "Check it" }, { kind: "agent", note: true, id: "n1", text }, { kind: "tools", id: "t2", steps: [{ id: "s", kind: "run", lines: [] }] }]);
  return Object.assign(c, over);
}

test("a thought of a few sentences is whole even in the narrowest chat; a long one is folded and opens by a press", () => {
  const NARROW = 300;
  assert.equal(rowsOf(words(LONGEST_NARRATION), { width: NARROW }).some((r) => r.kind === "fold"), false);
  const c = chatOfNote(words(700), {}), rows = c.rows();
  const fold = rows.find((r) => r.kind === "fold");
  assert.equal(fold.open, false);
  assert.ok(rows.find((r) => r.id === "n1").clip > 0);
  c.toggleFold(fold, rows);
  assert.equal(c.rows().find((r) => r.kind === "fold").open, true);
  assert.equal(c.rows().find((r) => r.id === "n1").clip, undefined);
  const reply = chatOf([{ kind: "agent", id: "a1", text: words(700) }]);
  assert.equal(reply.rows().some((r) => r.kind === "fold"), false, "a reply of that length is not folded");
});

test("a thought is drawn like the reply beside it: same row, same actions under it", () => {
  const drawn = (note) => chatOf([{ kind: "agent", id: "a1", ...note, text: SAID }]).rows().map(({ kind, bar }) => [kind, bar?.acts]);
  assert.deepEqual(drawn({ note: true }), drawn({}));
});

const codex = (type, payload, s) => ({ timestamp: at(s), type, payload });
const REASONED = { type: "reasoning", id: "rs_1", summary: [{ type: "summary_text", text: "**Checking the widths**" }, { type: "summary_text", text: "**Reading the log**" }], encrypted_content: "gAAA" };
const CODEX = [codex("response_item", { type: "message", role: "user", content: [{ type: "input_text", text: "Check it" }] }, 0),
  codex("response_item", { type: "function_call", name: "shell", arguments: "{\"command\":\"ls\"}", call_id: "c1" }, 1),
  codex("response_item", REASONED, 2), codex("response_item", { ...REASONED, id: "rs_2", summary: [] }, 3),
  codex("response_item", { type: "function_call", name: "shell", arguments: "{\"command\":\"ls\"}", call_id: "c2" }, 4),
  codex("response_item", { type: "message", role: "assistant", content: [{ type: "output_text", text: "Done." }] }, 5)];
const said = (s, content) => ({ type: "message", id: `p${s}`, timestamp: at(s), message: { role: "assistant", content } });
const PI = [{ type: "message", id: "p0", timestamp: at(0), message: { role: "user", content: [{ type: "text", text: "Check it" }] } },
  said(1, [{ type: "toolCall", id: "c1", name: "bash", arguments: { command: "ls" } }]),
  said(2, [{ type: "thinking", thinking: SAID, thinkingSignature: "reasoning_content" }, { type: "toolCall", id: "c2", name: "bash", arguments: { command: "ls" } }]),
  said(3, [{ type: "thinking", thinking: "", thinkingSignature: "x" }, { type: "text", text: "Done." }])];
const planned = (step, s, more) => ({ step_index: step, source: "MODEL", type: "PLANNER_RESPONSE", status: "DONE", created_at: at(s), ...more });
const CALL = [{ name: "run_command", args: { CommandLine: "ls" } }];
const ANTIGRAVITY = [{ step_index: 0, source: "USER_EXPLICIT", type: "USER_INPUT", status: "DONE", created_at: at(0), content: "<USER_REQUEST>\nCheck it\n</USER_REQUEST>" },
  planned(1, 1, { tool_calls: CALL }), planned(3, 2, { thinking: `${SAID}\n\n`, tool_calls: CALL }), planned(5, 3, { thinking: "", content: "Done." })];

test("Codex, Pi, OpenCode and Antigravity show the thoughts their logs hold in the same way", () => {
  const seen = (kind, recs) => { const c = read(kind, recs); return [shape(c), notesOf(c)]; };
  const SPLIT = ["user", "tools", "note", "tools", "agent"];
  assert.deepEqual(seen("codex", CODEX), [SPLIT, ["**Checking the widths**\n\n**Reading the log**"]]);
  for (const kind of ["pi", "opencode"]) assert.deepEqual(seen(kind, PI), [SPLIT, [SAID]], kind);
  assert.deepEqual(seen("antigravity", ANTIGRAVITY), [SPLIT, [SAID]]);
});

test("a thought in the record of the answer comes before the answer", () => {
  const pi = read("pi", [PI[0], said(1, [{ type: "thinking", thinking: SAID }, { type: "text", text: "Done." }])]);
  const agy = read("antigravity", [ANTIGRAVITY[0], planned(1, 1, { thinking: SAID, content: "Done." })]);
  for (const c of [pi, agy]) {
    assert.deepEqual(shape(c), ["user", "note", "agent"]);
    assert.equal(new Set(c.items.map((x) => x.id)).size, 3);
  }
});

function withLog(recs, use) {
  const dir = mkdtempSync(join(tmpdir(), "pb-notes-")), path = join(dir, "log.jsonl");
  try {
    writeFileSync(path, recs.map((r) => `${JSON.stringify(r)}\n`).join(""));
    return use(path);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
const sh = (script, args) => spawnSync("sh", ["-c", script, "log", ...args], { encoding: "utf8", maxBuffer: 64 << 20 }).stdout;
const HUGE = "QUJD".repeat(20000);

test("reading the log keeps a thought whose signature is longer than the limit for a call, on opening and live, and leaves the signature behind", () => {
  const long = words(40000);
  withLog([asked(0, "Check it"), thinking(1, SAID, 2, HUGE), thinking(2, long, 2, HUGE), ran(3, "t1")], (path) => {
    for (const args of [["newest", path, "200", String(8 << 20)], ["since", path, "0", String(8 << 20)]]) {
      const got = readReply(sh(LOG, args)).records, c = new Conversation("claude");
      c.feed(got);
      assert.deepEqual(notesOf(c), [SAID, long], args[0]);
      assert.ok(got.every((r) => !r.data.includes(HUGE)), args[0]);
    }
  });
});

test("reading a Codex log keeps the reasoning that has a summary, without its encrypted part, and drops the rest", () => {
  withLog(CODEX.map((r) => (r.payload.type === "reasoning" ? { ...r, payload: { ...r.payload, encrypted_content: HUGE } } : r)), (path) => {
    const got = readReply(sh(LOG, ["newest", path, "200", String(8 << 20)])).records;
    assert.equal(got.filter((r) => r.data.includes("\"reasoning\"")).length, 1);
    assert.ok(got.every((r) => !r.data.includes(HUGE)));
  });
});

test("a thought that comes live is there once, in the same place as when the log is opened again", async () => {
  await withLogAsync(async (path) => {
    const all = TURN.map((r) => `${JSON.stringify(r)}\n`), live = new Conversation("claude");
    const tail = new LogTail(async (args) => ({ stdout: sh(LOG, args) }));
    tail.open(path);
    for (let n = 1; n <= all.length; n++) {
      writeFileSync(path, all.slice(0, n).join(""));
      const got = await tail.pull();
      live.feed(got.records);
    }
    const again = new Conversation("claude");
    again.feed(readReply(sh(LOG, ["newest", path, "200", String(8 << 20)])).records);
    assert.deepEqual(live.items, again.items);
    assert.equal(notesOf(live).length, 1);
  });
});
async function withLogAsync(use) {
  const dir = mkdtempSync(join(tmpdir(), "pb-notes-"));
  try { await use(join(dir, "log.jsonl")); } finally { rmSync(dir, { recursive: true, force: true }); }
}

test("find looks in thoughts too, also in the part of the log not loaded yet", async () => {
  for (const [kind, recs, word] of [["claude", TURN, "lost"], ["codex", CODEX, "widths"], ["pi", PI, "lost"], ["antigravity", ANTIGRAVITY, "lost"]]) {
    const { items } = await withLog(recs, (path) => readTexts(kind, sh(LOG, ["words", path]), async () => {}));
    assert.equal(hitsOf(items, word).length, 1, kind);
    assert.equal(marksOf([...items, { kind: "user", id: "u9999999", text: "Next" }])[0].answer.length > 0, true, kind);
    assert.ok(items.find((x) => x.text.includes(word)).note, kind);
  }
});

test("the sidebar's last words of a session stay those of its reply, never a thought", () => {
  const text = (recs) => recs.map((r) => JSON.stringify(r)).join("\n");
  const LATE = "One more look.";
  const claude = parseClaudeLog(text([...TURN, thinking(10, LATE, 2)]), "s1");
  const codexSaid = parseCodexLog(text([codex("session_meta", { id: "s1", cwd: "/w" }, 0), ...CODEX, codex("response_item", REASONED, 6)]));
  const pi = parsePiLog(text([{ type: "session", id: "s1", cwd: "/w", timestamp: at(0) }, ...PI, said(4, [{ type: "thinking", thinking: LATE }])]), "s1");
  assert.deepEqual([claude, codexSaid, pi].map((f) => f.lastAssistantText), ["Fixed.", "Done.", "Done."]);
});
