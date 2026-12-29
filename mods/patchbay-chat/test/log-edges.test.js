import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mdParts } from "../md-parts.js";
import { newest, readLog, runLog, PAGE_BYTES } from "./log-rows.mjs";

const dir = mkdtempSync(join(tmpdir(), "pb-edges-"));
after(() => rmSync(dir, { recursive: true, force: true }));

const said = (text, more = {}) => JSON.stringify({ isSidechain: false, type: "user", message: { role: "user", content: text }, ...more });
let n = 0;
function logOf(...lines) {
  const path = join(dir, `${n++}.jsonl`);
  writeFileSync(path, lines.join(""));
  return path;
}
const whole = (line) => `${line}\n`;
const wordsOf = ({ records }) => records.map((r) => JSON.parse(r.data).message.content);
const bytes = (...lines) => Buffer.byteLength(lines.join(""));

test("a last line still being written is left for the next read, however the log is asked", () => {
  const first = whole(said("one")), half = said("two").slice(0, 60), path = logOf(first, half);
  for (const reply of [newest(path), readLog("since", path, 0, PAGE_BYTES), readLog("before", path, 1e12, 200, PAGE_BYTES)]) {
    assert.deepEqual([wordsOf(reply), reply.from, reply.to], [["one"], 0, bytes(first)]);
  }
  appendFileSync(path, `${said("two").slice(60)}\n`);
  assert.deepEqual(wordsOf(readLog("since", path, bytes(first), PAGE_BYTES)), ["two"]);
});

const QUICK_BYTES = 256 * 1024;
test("a last line still being written and longer than the whole look back is not lost: the end is where it begins", () => {
  const ready = Array.from({ length: 40 }, (_, i) => whole(said(`w${i}`))), long = said("я".repeat(200_000));
  const cutAt = 350_000, path = logOf(...ready, Buffer.from(long).subarray(0, cutAt).toString("latin1"));
  writeFileSync(path, Buffer.concat([Buffer.from(ready.join("")), Buffer.from(long).subarray(0, cutAt)]));
  for (const first of [readLog("newest", path, 200, QUICK_BYTES), readLog("before", path, 1e12, 200, QUICK_BYTES)]) {
    assert.deepEqual([first.records.length, first.from, first.to], [40, 0, bytes(...ready)]);
  }
  appendFileSync(path, Buffer.concat([Buffer.from(long).subarray(cutAt), Buffer.from(`\n${whole(said("after"))}`)]));
  const then = readLog("since", path, bytes(...ready), PAGE_BYTES);
  assert.deepEqual(then.records.map((r) => r.kind), ["long", "line"]);
  assert.equal(then.from, bytes(...ready));
});

test("a line still being written, longer than what is caught up at once, is waited for: nothing is read anew until it is whole", () => {
  const ready = whole(said("one")), next = whole(said("two")), long = said("x".repeat(3_000_000)), catchUp = 2 << 20;
  const path = logOf(ready, long.slice(0, 2_500_000)), from = bytes(ready);
  assert.deepEqual(readLog("since", path, from, catchUp), { state: "read", from, to: from, records: [] });
  const withNext = logOf(ready, next, long.slice(0, 2_500_000));
  const reply = readLog("since", withNext, from, catchUp);
  assert.deepEqual([reply.state, wordsOf(reply), reply.to], ["read", ["two"], bytes(ready, next)]);
  appendFileSync(path, `${long.slice(2_500_000)}\n`);
  assert.equal(readLog("since", path, from, catchUp).state, "again");
});

test("a log that is nothing but a line still being written ends at its start", () => {
  assert.deepEqual(readLog("newest", logOf(said("x".repeat(400_000)).slice(0, 350_000)), 200, QUICK_BYTES), { state: "read", from: 0, to: 0, records: [] });
});

test("the search reads a reply as long as any line, a tool call in it or not", () => {
  const reply = (chars) => JSON.stringify({ isSidechain: false, message: { content: [{ type: "text", text: "found" }, { type: "tool_use", name: "Write", input: { content: "x".repeat(chars) } }] }, type: "assistant", uuid: "u" });
  const path = logOf(whole(reply(100_000)), whole(reply(300_000)));
  assert.deepEqual(readLog("words", path).records.map((r) => [r.kind, r.off]), [["line", 0]]);
  assert.deepEqual(newest(path).records.map((r) => r.kind), ["long", "long"]);
});

test("a line longer than the first look back is found whole, and what is before it stays in order", () => {
  const long = "я".repeat(120000), picture = { toolUse: "x".repeat(2_500_000) };
  const path = logOf(whole(said("one")), whole(said(long, {})), whole(said("big", picture)), whole(said("last")));
  const reply = newest(path);
  assert.deepEqual(reply.records.map((r) => r.kind), ["line", "line", "long", "line"]);
  assert.deepEqual(reply.records.map((r) => r.off), [...reply.records.map((r) => r.off)].sort((a, b) => a - b));
  assert.equal(reply.from, 0);
});

test("a log cut short or grown past the limit asks to be read anew; one that did not change says where it ends", () => {
  const line = whole(said("one")), path = logOf(line);
  assert.equal(readLog("since", path, 10_000, PAGE_BYTES).state, "again");
  assert.equal(readLog("since", path, 0, 10).state, "again");
  assert.deepEqual(readLog("since", path, bytes(line), 10), { state: "read", from: bytes(line), to: bytes(line), records: [] });
  assert.equal(readLog("newest", join(dir, "none"), 200, PAGE_BYTES).state, "gone");
  assert.deepEqual(newest(logOf()), { state: "read", from: 0, to: 0, records: [] });
});

test("reading on to a place inside a line takes that line whole", () => {
  const lines = ["one", "two", "three"].map((w) => whole(said(w))), path = logOf(...lines);
  const reply = readLog("through", path, 0, bytes(lines[0]) + 5);
  assert.deepEqual([wordsOf(reply), reply.to], [["one", "two"], bytes(lines[0], lines[1])]);
});

test("side conversations stay in the log, wherever their words would fit", () => {
  const path = logOf(whole(said("aside", { isSidechain: true }).replace(/^\{"isSidechain":false/, '{"isSidechain":true')), whole(said("main")));
  assert.deepEqual(wordsOf(newest(path)), ["main"]);
});

test("results asked by place come back under it, an empty place too", () => {
  const lines = [whole(said("one")), whole(said("two"))], path = logOf(...lines);
  const out = runLog("lines", path, 0, bytes(...lines), bytes(lines[0])).split("\n");
  assert.deepEqual([out[2], out[4], out[6]], [said("one"), "", said("two")]);
});

test("fences: one left open is words, a CRLF one closes, an empty block needs a line of its own", () => {
  assert.deepEqual(mdParts("a\n```js\nb"), [{ type: "md", text: "a\n```js\nb" }]);
  assert.deepEqual(mdParts("```js\r\nx\r\n```\r\nend"), [{ type: "code", lang: "js", code: "x\r" }, { type: "md", text: "end" }]);
  assert.deepEqual(mdParts("```\n```\nx\n```"), [{ type: "code", lang: "", code: "```\nx" }]);
  assert.deepEqual(mdParts("``` a`b\nx\n```"), [{ type: "md", text: "``` a`b\nx\n```" }]);
});
