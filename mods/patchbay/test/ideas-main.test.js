import "./stubs/hooks.mjs";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { H, resetHost } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";

const { default: Patchbay } = await import("../main.js");

const dir = mkdtempSync(join(tmpdir(), "pb-ideas-"));
const inbox = join(dir, "data", "patchbay", "ideas-inbox");
const ideasPath = join(dir, "data", "patchbay", "ideas.json");
after(() => rmSync(dir, { recursive: true }));

const drop = (name, o) => writeFileSync(join(inbox, `${name}.json`), typeof o === "string" ? o : JSON.stringify(o));
const left = () => readdirSync(inbox).sort();
const ideas = () => JSON.parse(readFileSync(ideasPath, "utf8")).ideas;
const keys = () => {
  const k = Object.create(Patchbay.prototype);
  Object.assign(k, { config: parseConfig("{}", "/h"), published: {} });
  return k;
};

const runTheRealFindRmAndStat = async (command, args) => {
  try { return { code: 0, stdout: execFileSync(command, args, { encoding: "utf8" }), stderr: "" }; }
  catch (e) { return { code: e.status ?? 1, stdout: "", stderr: String(e) }; }
};

beforeEach(() => {
  rmSync(join(dir, "data"), { recursive: true, force: true });
  mkdirSync(inbox, { recursive: true });
  resetHost({ appHome: dir, home: "/h", terminals: [] });
  H.exec = runTheRealFindRmAndStat;
});

test("two files: two ideas in one write, newest first, ids from the file names; files removed", async () => {
  drop("100-1-aa", { title: "first", body: "b1", cwd: "/w", at: 100 });
  drop("200-1-bb", { title: "second", cwd: "/w", at: 200 });
  await keys().ingestIdeas();
  assert.deepEqual(ideas().map((i) => [i.id, i.title]), [["200-1-bb", "second"], ["100-1-aa", "first"]]);
  assert.deepEqual(left(), []);
  assert.equal(H.shared["patchbay.ideas"].count, 2);
});

test("bad JSON, an empty title and a too large file are removed and add nothing", async () => {
  drop("1-1-aa", "not json {");
  drop("2-1-bb", { title: "   ", body: "x" });
  drop("3-1-cc", { title: "big", body: "x".repeat(70000) });
  await keys().ingestIdeas();
  assert.equal(existsSync(ideasPath), false);
  assert.deepEqual(left(), []);
  assert.equal(H.shared["patchbay.ideas"].count, 0);
});

test("an idea from a branch terminal records the parent conversation", async () => {
  H.terminals = [{ address: "f1", labels: { "patchbay.side": "parent-s" } }];
  drop("1-1-aa", { title: "from branch", session: "fork-s", terminal: "f1" });
  drop("2-1-bb", { title: "plain", session: "own-s", terminal: "zz" });
  await keys().ingestIdeas();
  const by = Object.fromEntries(ideas().map((i) => [i.title, i.session]));
  assert.deepEqual(by, { "from branch": "parent-s", plain: "own-s" });
});

test("files are removed only after the write: they stay when it fails, and are filed by the next run (no duplicate)", async () => {
  drop("1-1-aa", { title: "kept", at: 5 });
  H.failWrites = 3;
  await keys().ingestIdeas();
  assert.equal(existsSync(ideasPath), false);
  assert.deepEqual(left(), ["1-1-aa.json"]);
  H.failWrites = 0;
  await keys().ingestIdeas();
  assert.deepEqual(ideas().map((i) => i.title), ["kept"]);
  assert.deepEqual(left(), []);
});

test("one run at a time: a request during a run triggers one more run; a file a crash left after its write (its id already in the list) is not filed twice", async () => {
  drop("1-1-aa", { title: "one", at: 1 });
  const k = keys();
  const a = k.ingestIdeas();
  drop("2-1-bb", { title: "two", at: 2 });
  const b = k.ingestIdeas();
  await Promise.all([a, b]);
  assert.deepEqual(ideas().map((i) => i.title).sort(), ["one", "two"]);
  assert.deepEqual(left(), []);
  writeFileSync(join(inbox, "1-1-aa.json"), JSON.stringify({ title: "one", at: 1 }));
  await k.ingestIdeas();
  assert.equal(ideas().length, 2, "a file a crash left after its write, its id already in the list, is not filed twice");
});

test("a stat or read that fails keeps the file; the next run files it", async () => {
  drop("1-1-aa", { title: "later", at: 5 });
  const real = H.exec;
  let failStat = 1;
  H.exec = async (c, a) => (c === "stat" && failStat-- > 0 ? { code: 1, stdout: "", stderr: "" } : real(c, a));
  await keys().ingestIdeas();
  assert.equal(existsSync(ideasPath), false);
  assert.deepEqual(left(), ["1-1-aa.json"]);
  await keys().ingestIdeas();
  assert.deepEqual(ideas().map((i) => i.title), ["later"]);
  assert.deepEqual(left(), []);
});

test("ideas.json that is not JSON: count is still published at start", async () => {
  writeFileSync(ideasPath, "{ broken");
  drop("1-1-aa", { title: "x" });
  await keys().ingestIdeas();
  assert.equal(H.shared["patchbay.ideas"].count, 0);
});

test("a file that is not JSON in ideas.json is never replaced; the inbox is kept", async () => {
  writeFileSync(ideasPath, "{ broken");
  drop("1-1-aa", { title: "x" });
  await keys().ingestIdeas();
  assert.equal(readFileSync(ideasPath, "utf8"), "{ broken");
  assert.deepEqual(left(), ["1-1-aa.json"]);
});

test("a file that does not parse and is younger than 5 s stays for the next run, as an old writer may still be writing it; an old one is removed", async () => {
  drop(`${Date.now()}-1-aa`, "{ half writ");
  drop("1-1-bb", "not json");
  await keys().ingestIdeas();
  assert.equal(left().length, 1);
  assert.match(left()[0], /^\d{13}-1-aa\.json$/);
});

test("a request from a remote branch terminal finds its parent by the address' tail, as the CLI does not know the machine prefix", async () => {
  H.terminals = [{ address: "m1/f1", labels: { "patchbay.side": "parent-s" } }];
  drop("1-1-aa", { title: "remote", session: "fork-s", terminal: "f1" });
  await keys().ingestIdeas();
  assert.equal(ideas()[0].session, "parent-s");
});

test("an empty inbox is seen by listing the folder: no process is started to look into it", async () => {
  await keys().fileIdeas();
  assert.deepEqual(H.execs.filter(([c]) => c === "find"), []);
  drop("100-1-aa", { title: "first", body: "b1", cwd: "/w", at: 100 });
  await keys().fileIdeas();
  assert.equal(H.execs.filter(([c]) => c === "find").length, 1);
  assert.deepEqual(ideas().map((i) => i.title), ["first"]);
});

test("an idea from the coordinator's own terminal or folder is marked, whatever the file says", async () => {
  const config = parseConfig(JSON.stringify({ version: 1, worlds: [{ id: "fw", name: "Eastley", projects: [{ id: "backend", folder: "/w" }] }] }), "/h");
  drop("1-1-aa", { title: "its folder", cwd: "/h/.herdr/coordinators/fw" });
  drop("2-1-bb", { title: "a worker", cwd: "/w", by: "coordinator" });
  await Object.assign(keys(), { config }).ingestIdeas();
  assert.deepEqual(Object.fromEntries(ideas().map((i) => [i.title, i.by])), { "its folder": "coordinator", "a worker": undefined });
});
