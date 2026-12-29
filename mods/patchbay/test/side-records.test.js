import "./stubs/hooks.mjs";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resetHost } from "./stubs/ui.mjs";
import { SIDE_LIMITS, parseSideRecords, serializeSideRecords, titleOf, addRecord, touchRecord, removeRecord,
  rowsFor, lastFree } from "../lib/side-records.js";

const io = await import("../io.js");
const dir = mkdtempSync(join(tmpdir(), "pb-side-records-"));
after(() => rmSync(dir, { recursive: true }));
beforeEach(() => {
  rmSync(join(dir, "data"), { recursive: true, force: true });
  resetHost({ appHome: dir, home: join(dir, "home") });
  mkdirSync(io.dataDir(), { recursive: true });
});

const rec = (id, parent = "p1", usedAt = 1) => ({ id, conv: `c-${id}`, parent, agent: "claude", title: id, quote: "", createdAt: 1, cutAt: 1, usedAt });
const doc = (...branches) => ({ version: 1, branches });

test("parseSideRecords: bad text is an empty list, a bad entry is dropped and a good neighbour stays", () => {
  assert.deepEqual(parseSideRecords("nope"), { version: 1, branches: [] });
  const text = JSON.stringify({ version: 1, branches: [{ id: "a", parent: "p1" }, { id: "b", conv: "c" }, rec("ok")] });
  assert.deepEqual(parseSideRecords(text).branches.map((b) => b.id), ["ok"]);
});

test("a quote of 700 characters is stored as 600", () => {
  const text = JSON.stringify({ branches: [{ ...rec("a"), quote: "q".repeat(700) }] });
  assert.equal(parseSideRecords(text).branches[0].quote.length, SIDE_LIMITS.quote);
  assert.equal(SIDE_LIMITS.quote, 600);
});

test("serializeSideRecords round-trips through parseSideRecords", () => {
  const d = doc(rec("a"), rec("b"));
  assert.deepEqual(parseSideRecords(serializeSideRecords(d)), d);
});

test("titleOf: a quote in guillemets, else the text, cut to 48, whitespace collapsed", () => {
  const t = titleOf("  first   line\nsecond", "ignored");
  assert.ok(t.startsWith("«first line second"));
  assert.ok(t.length <= 48);
  assert.equal(titleOf("", "x".repeat(80)).length, 48);
  assert.equal(titleOf("", "  a \n b  "), "a b");
  assert.ok(titleOf("q".repeat(100), "").length <= 48);
});

test("titles are cut by characters, never leaving half an emoji", () => {
  const halves = /[\ud800-\udfff]/u;
  assert.equal(titleOf("", "😀".repeat(80)), "😀".repeat(48));
  assert.equal(titleOf("😀".repeat(80), ""), `«${"😀".repeat(46)}»`);
  const kept = parseSideRecords(JSON.stringify({ version: 1, branches: [{ ...rec("a"), title: "😀".repeat(80) }] })).branches[0].title;
  assert.equal(kept, "😀".repeat(48));
  for (const t of [titleOf("", "a😀".repeat(40)), titleOf("a😀".repeat(40), ""), kept]) assert.doesNotMatch(t, halves);
});

test("addRecord twice with one id keeps one; touchRecord changes only usedAt", () => {
  const once = addRecord(doc(), rec("a"));
  assert.equal(addRecord(once, rec("a")), once);
  const touched = touchRecord(once, "a", 99);
  assert.deepEqual(touched.branches[0], { ...rec("a"), usedAt: 99 });
  assert.equal(touchRecord(once, "zz", 5), once);
});

test("removeRecord of an unknown id returns the same object", () => {
  const d = doc(rec("a", "p1"), rec("b", "p2"));
  assert.equal(removeRecord(d, "zz"), d);
  assert.deepEqual(removeRecord(d, "a").branches.map((b) => b.id), ["b"]);
});

test("rowsFor: only the parent's rows, newest first, busy for ids in the set", () => {
  const d = doc(rec("a", "p1", 1), rec("b", "p1", 3), rec("c", "p2", 9), rec("d", "p1", 2));
  const rows = rowsFor(d, "p1", new Set(["d"]));
  assert.deepEqual(rows.map((r) => [r.id, r.busy]), [["b", false], ["d", true], ["a", false]]);
  assert.deepEqual(Object.keys(rows[0]).sort(), ["busy", "id", "title", "usedAt"]);
});

test("lastFree skips busy records; none free is null", () => {
  const d = doc(rec("a", "p1", 1), rec("b", "p1", 3));
  assert.equal(lastFree(d, "p1", new Set(["b"])).id, "a");
  assert.equal(lastFree(d, "p1", new Set(["a", "b"])), null);
  assert.equal(lastFree(d, "p9", new Set()), null);
});

test("saveSideRecords writes the edit and readSideRecords reads it back", async () => {
  const r = await io.saveSideRecords((d) => addRecord(d, rec("a")));
  assert.equal(r.ok, true);
  assert.deepEqual((await io.readSideRecords()).branches.map((b) => b.id), ["a"]);
  assert.equal(io.sideRecordsFile().endsWith("side-branches.json"), true);
});

test("a side-branches.json that is not JSON is never replaced by an empty list", async () => {
  writeFileSync(io.sideRecordsFile(), "not json at all");
  const r = await io.saveSideRecords((d) => addRecord(d, rec("a")));
  assert.equal(r.ok, false);
  assert.equal(readFileSync(io.sideRecordsFile(), "utf8"), "not json at all");
});
