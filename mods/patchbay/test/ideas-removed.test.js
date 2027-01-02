import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { H } from "./stubs/ui.mjs";
import { registerFileHooks, data, IDEAS, NOW, mkcx, keys, ideasFile, realExec } from "./ideas-window-kit.mjs";
import { KEPT_MS, parseRemoved, removedSince, restoreIdeas, withRemoved, withoutOld } from "../lib/ideas-removed.js";

registerFileHooks();

const FULL = { id: "co", title: "Put off", body: "why\nand how", projectId: "prints", session: "s7", at: NOW - 999999, by: "coordinator" };
const removedPath = join(data, "ideas-removed.json");
const removed = () => JSON.parse(readFileSync(removedPath, "utf8")).removed;
const keep = (ideas) => writeFileSync(join(data, "ideas.json"), JSON.stringify({ version: 1, ideas }));
const act = (k, action, ids, at, earlier = []) => { H.shared["patchbay.ideas.act"] = { id: ids[0], ids, action, at, earlier }; return k.ideasActTick(mkcx()); };
async function quietly(work) {
  const was = console.log, lines = [];
  console.log = (...a) => lines.push(a.join(" "));
  try { await work(); } finally { console.log = was; }
  return lines;
}

test("a deleted idea comes back whole: text, project, date, who wrote it, its session and the same id", async () => {
  keep([...IDEAS, FULL]);
  const k = keys(), at = Date.now();
  await act(k, "delete", ["co", "i2"], at);
  assert.deepEqual(ideasFile().map((i) => i.id), ["i1"]);
  assert.deepEqual(removed().map((r) => r.idea.id).sort(), ["co", "i2"]);
  await act(k, "restore", ["co", "i2"], at + 1);
  assert.deepEqual(ideasFile().find((i) => i.id === "co"), FULL);
  assert.deepEqual(ideasFile().map((i) => i.id), ["i2", "co", "i1"], "newest first, as the file is kept");
  assert.deepEqual(removed(), [], "nothing is left to take back");
});

test("an idea filed between the deletion and the return stays", async () => {
  const k = keys(), at = Date.now();
  await act(k, "delete", ["i1"], at);
  writeFileSync(join(data, "ideas-inbox", "1-1-aa.json"), JSON.stringify({ title: "from a coordinator", at: NOW }));
  await k.ingestIdeas();
  await act(k, "restore", ["i1"], at + 1);
  assert.deepEqual(ideasFile().map((i) => i.title).sort(), ["Cache the board", "Loose thought", "from a coordinator"]);
});

test("an idea filed while several are moved is kept: every write edits the file as it is now", async () => {
  const k = keys(), at = Date.now();
  writeFileSync(join(data, "ideas-inbox", "1-1-aa.json"), JSON.stringify({ title: "just came", at: NOW }));
  H.shared["patchbay.ideas.act"] = { id: "i1", ids: ["i1", "i2"], action: "project", projectId: "prints", at, earlier: [] };
  await k.ideasActTick(mkcx());
  assert.deepEqual(ideasFile().map((i) => [i.title, i.projectId]).sort(), [["Cache the board", "prints"], ["Loose thought", "prints"], ["just came", null]]);
});

test("a deletion and its return in one look are done in the order they were asked", async () => {
  const k = keys(), at = Date.now();
  await act(k, "restore", ["i2"], at + 1, [{ id: "i2", ids: ["i2"], action: "delete", at }]);
  assert.deepEqual(ideasFile().map((i) => i.id), ["i2", "i1"]);
  await act(k, "delete", ["i2"], at + 3, [{ id: "i2", ids: ["i2"], action: "restore", at: at + 2 }]);
  assert.deepEqual(ideasFile().map((i) => i.id), ["i1"]);
});

test("a return asked while the deletion is still being written waits for it", async () => {
  const k = keys(), at = Date.now(), real = H.exec;
  H.exec = async (c, a) => { await new Promise((r) => { setTimeout(r, 20); }); return real(c, a); };
  writeFileSync(join(data, "ideas-inbox", "1-1-aa.json"), JSON.stringify({ title: "slow filing", at: NOW }));
  const first = act(k, "delete", ["i2"], at);
  const second = act(k, "restore", ["i2"], at + 1);
  await Promise.all([first, second]);
  assert.ok(ideasFile().some((i) => i.id === "i2"));
  H.exec = realExec;
});

test("when the copy for taking back cannot be written, the idea is not deleted", async () => {
  const k = keys();
  H.failWrites = 3;
  const lines = await quietly(() => act(k, "delete", ["i2"], Date.now()));
  assert.equal(ideasFile().length, 2);
  assert.match(lines.join("|"), /a deleted idea stays/);
});

test("when the return cannot be written, the copy is kept for another try", async () => {
  const k = keys(), at = Date.now();
  await act(k, "delete", ["i2"], at);
  H.failWrites = 3;
  await quietly(() => act(k, "restore", ["i2"], at + 1));
  assert.deepEqual(removed().map((r) => r.idea.id), ["i2"]);
  await act(k, "restore", ["i2"], at + 2);
  assert.equal(ideasFile().length, 2);
});

test("an idea that became an issue is not offered back", async () => {
  const k = keys();
  H.shared["patchbay.ideas.done"] = { id: "i2", at: Date.now() };
  await k.ideasActTick(mkcx());
  assert.deepEqual(ideasFile().map((i) => i.id), ["i1"]);
  assert.equal(existsSync(removedPath), false);
});

test("deleted ideas do not stay on disk: a minute later and at the next start they are forgotten", () => {
  const doc = withRemoved(parseRemoved(""), { ideas: [FULL], now: 1000 });
  assert.equal(removedSince(doc, 1000 + KEPT_MS - 1, KEPT_MS).length, 1);
  assert.deepEqual(withoutOld(doc, 1000 + KEPT_MS).removed, []);
  assert.equal(withoutOld(doc, 1001), doc, "nothing old: the same document, so nothing is written");
});

test("an idea already there is not put back twice, and a spoiled file holds nothing", () => {
  const doc = { version: 1, ideas: IDEAS };
  assert.equal(restoreIdeas(doc, [IDEAS[0]]), doc);
  for (const src of ["", "{ bad", "null", "{\"removed\":[{\"idea\":{\"id\":\"x\"},\"removedAt\":1},{\"idea\":null}]}"]) assert.deepEqual(parseRemoved(src).removed, []);
});
