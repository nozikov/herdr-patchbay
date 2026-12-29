import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePiLog, piParser } from "../lib/pi-log.js";
import { isLogOf } from "../lib/live.js";
import { chatless, wantedView, CHAT_AGENTS } from "../lib/view.js";

const read = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
const ID = "ses_abc123";

test("an opencode cache reads as facts under the opencode agent: the header gives id and folder, the reply the last text", () => {
  const f = parsePiLog(read("opencode/basic.jsonl"), ID, { agent: "opencode" });
  assert.deepEqual([f.agent, f.id, f.cwd, f.title], ["opencode", ID, "/Users/a/p", "ISBN lookup"]);
  assert.equal(f.turns, 1);
  assert.equal(f.lastAssistantText, "The ISBN table is BOOK_EDITIONS.");
  assert.equal(f.turnState, "ended");
  assert.equal(f.lastUserAt, Date.parse("2026-12-03T13:58:35.412Z"));
  assert.equal(f.lastAssistantAt, Date.parse("2026-12-03T13:58:46.701Z"));
});

test("a mid-turn shell call is running work with the command; the parser keeps the opencode agent", () => {
  const p = piParser(ID, { partial: true, agent: "opencode" });
  for (const line of read("opencode/basic.jsonl").split("\n")) {
    p.push(line);
    if (line.includes('"toolCall"')) {
      const mid = p.facts();
      assert.deepEqual(mid.activity, { key: "run", params: { cmd: "rg ISBN" } });
      assert.equal(mid.turnState, "running");
      assert.equal(mid.agent, "opencode");
    }
  }
});

test("the pi parser still names pi by default", () => {
  assert.equal(parsePiLog(read("opencode/basic.jsonl"), ID).agent, "pi");
});

test("opencode's cache file is its log, and the chat reads it: a bare opencode session has a chat", () => {
  assert.equal(isLogOf("opencode", ID, `/logs/${ID}.jsonl`), true);
  assert.equal(isLogOf("opencode", ID, "/logs/other.jsonl"), false);
  assert.ok(CHAT_AGENTS.includes("opencode"));
  assert.equal(chatless({ id: "t-x-1", bare: true, agent: "opencode" }), false);
  assert.equal(wantedView({ id: "s1", view: null, agent: "opencode" }, new Map(), "chat"), "chat");
});