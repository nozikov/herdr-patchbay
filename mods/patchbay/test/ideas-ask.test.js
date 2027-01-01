import "./stubs/hooks.mjs";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { H, resetHost } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";
import { boardCards } from "../lib/parked.js";
const { SESSIONS_BOARD } = await import("../roles/shared.js");
const { default: Patchbay } = await import("../main.js");

const CFG = parseConfig(JSON.stringify({ version: 1, worlds: [
  { id: "fw", name: "Eastley", projects: [{ id: "backend", name: "API", folder: "/w/backend" }] },
  { id: "sh", name: "Ashdown", projects: [{ id: "other", folder: "/w/other" }] }] }), "/h");
const COORD = { id: "c1", name: "Coordinator", worldId: "fw", coordinates: "fw", address: "t3", lastAt: 10 };
const WORKER = { id: "s1", name: "Worker", worldId: "fw", projectId: "backend", address: "t12", dir: "/w/backend" };
const dir = mkdtempSync(join(tmpdir(), "pb-idea-ask-"));
const file = join(dir, "data/patchbay/ideas.json");
after(() => rmSync(dir, { recursive: true }));
const ideas = () => { try { return JSON.parse(readFileSync(file, "utf8")).ideas; } catch { return []; } };
let v;
const A_BUSY_MAC_WRITES_WITHIN_MS = 1000;
let isHung;
const cx = { sleep: () => (isHung ? new Promise((resolve) => setTimeout(resolve, A_BUSY_MAC_WRITES_WITHIN_MS)) : new Promise(() => {})) };
const ask = (args, terminal = "t3") => v.agentAnswer({ kind: "idea", terminal, cwd: "/tmp", args }, cx);

beforeEach(() => {
  isHung = false;
  rmSync(join(dir, "data"), { recursive: true, force: true });
  mkdirSync(join(dir, "data/patchbay"), { recursive: true });
  resetHost({ appHome: dir, home: "/h", terminals: ["t3", "t12"].map((address) => ({ address, state: "live" })) });
  H.shared[SESSIONS_BOARD] = { boot: Date.now(), cards: boardCards({ records: {} }, [COORD, WORKER], CFG) };
  v = Object.assign(Object.create(Patchbay.prototype), { config: CFG, keysStart: Date.now(), published: {} });
});

test("the coordinator's idea is in the project's ideas with its mark before the command says so", async () => {
  assert.deepEqual(await ask({ project: "backend", title: " Retries ", body: "Put off until 2.4" }), { ok: true, text: 'saved to the ideas of "API": Retries' });
  const [idea] = ideas();
  assert.deepEqual([idea.title, idea.body, idea.projectId, idea.by, idea.session], ["Retries", "Put off until 2.4", "backend", "coordinator", "c1"]);
  assert.equal(H.shared["patchbay.ideas"].count, 1);
});

test("a project can be named, and an ordinary session's idea has no mark", async () => {
  assert.equal((await ask({ project: "api", title: "a" }, "t12")).ok, true);
  assert.equal("by" in ideas()[0], false);
});

test("a repeat after a lost answer writes nothing twice", async () => {
  await ask({ project: "backend", title: "a", body: "b" });
  assert.deepEqual(await ask({ project: "backend", title: "a", body: "b" }), { ok: true, text: 'already saved in the ideas of "API": a' });
  assert.equal(ideas().length, 1);
  await ask({ project: "backend", title: "a", body: "other" });
  assert.equal(ideas().length, 2);
});

test("a project of another world, an unknown one, an empty title and a strange terminal are refused, and nothing is written", async () => {
  assert.deepEqual(await ask({ project: "other", title: "a" }), { ok: false, error: 'No project "other" in world "Eastley". Its projects: backend.' });
  assert.equal((await ask({ project: "nope", title: "a" })).ok, false);
  assert.equal((await ask({ project: "backend", title: " " })).ok, false);
  assert.equal((await ask({ project: "backend", title: "a" }, "t99")).ok, false);
  assert.deepEqual(ideas(), []);
});

test("a write Herdr never ends is tried once more, and then it is said that nothing is saved", async () => {
  isHung = true;
  H.hangWrites = 1;
  assert.equal((await ask({ project: "backend", title: "a" })).ok, true);
  assert.equal(ideas().length, 1);
  H.hangWrites = 2;
  assert.match((await ask({ project: "backend", title: "b" })).error, /not saved/);
  assert.equal(ideas().length, 1);
});

test("a file that cannot be written is said to the asker", async () => {
  H.failWrites = 3;
  assert.match((await ask({ project: "backend", title: "a" })).error, /not saved/);
  writeFileSync(file, "{ broken");
  assert.match((await ask({ project: "backend", title: "a" })).error, /not saved/);
  assert.equal(readFileSync(file, "utf8"), "{ broken");
});
