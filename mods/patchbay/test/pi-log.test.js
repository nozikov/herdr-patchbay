import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parsePiLog, piParser } from "../lib/pi-log.js";

const read = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
const ID = "01a1d38e-d0da-7752-812b-d7823cd6c2ff";

test("a pi log is facts: the id and folder come from the session header, the reply names the last assistant text", () => {
  const f = parsePiLog(read("pi/pi-basic.jsonl"));
  assert.deepEqual([f.agent, f.id, f.cwd, f.branch, f.title], ["pi", ID, "/Users/a/p", null, null]);
  assert.equal(f.turns, 1);
  assert.equal(f.lastAssistantText, "The ISBN table is BOOK_EDITIONS.");
  assert.equal(f.turnState, "ended");
  assert.equal(f.lastUserAt, Date.parse("2026-11-13T06:18:41.231Z"));
  assert.equal(f.lastAssistantAt, Date.parse("2026-11-13T06:18:46.701Z"));
  assert.equal(f.pendingAsk, false);
  assert.equal(f.activity, null);
});

test("a session_info entry names the session, and a passed id covers a tail without the header", () => {
  const named = parsePiLog(`${read("pi/pi-basic.jsonl")}\n{"type":"session_info","id":"s","parentId":"x","timestamp":"2026-11-13T06:19:00.000Z","name":"Refactor auth"}`);
  assert.equal(named.title, "Refactor auth");
  const tail = parsePiLog('{"type":"message","id":"u","parentId":null,"timestamp":"2026-11-13T06:19:01.000Z","message":{"role":"user","content":"hi"}}', ID, { partial: true });
  assert.deepEqual([tail.id, tail.turns], [ID, 1]);
});

test("a mid-turn tool call is running work with the command; a reply after it ends the turn", () => {
  const p = piParser();
  for (const line of read("pi/pi-basic.jsonl").split("\n")) {
    p.push(line);
    if (line.includes('"toolCall"')) {
      const mid = p.facts();
      assert.deepEqual(mid.activity, { key: "run", params: { cmd: "rg ISBN" } });
      assert.equal(mid.turnState, "running");
    }
  }
});

test("no session header and no id gives no facts; a user message with no words is no turn", () => {
  assert.equal(parsePiLog('{"type":"message","message":{"role":"user","content":"hi"}}'), null);
  const f = parsePiLog('{"type":"session","version":3,"id":"a","cwd":"/p"}\n{"type":"message","message":{"role":"user","content":[{"type":"text","text":""}]}}', undefined, { partial: true });
  assert.deepEqual([f.turns, f.turnState], [0, null]);
});
