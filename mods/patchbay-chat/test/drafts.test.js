import { test } from "node:test";
import assert from "node:assert/strict";
import { Drafts, draftName, WRITE_AFTER_MS, MAX_IN_MEMORY } from "../drafts.js";

function memoryFolder(files = {}, gone = []) {
  const calls = [];
  return {
    files, calls,
    read: async (n) => { calls.push(["read", n]); return n in files ? files[n] : null; },
    write: async (n, t) => { calls.push(["write", n]); files[n] = t; },
    remove: async (n) => { calls.push(["remove", n]); delete files[n]; },
    exists: async (p) => !gone.includes(p),
  };
}

const ID = "0a1b2c3d-5555-4222-8333-444455556666";
const F = { path: "/x/a.png", name: "a.png", image: true, temp: true };

test("draftName: a session id as a file name; anything else (a path, dots, empty) none", () => {
  assert.equal(draftName(ID), `${ID}.json`);
  assert.equal(draftName("rollout-2026-11-10T09-00-00-abc"), "rollout-2026-11-10T09-00-00-abc.json");
  for (const bad of ["../x", "a/b", "..", ".", "", null, undefined, "@t7", "a b"]) assert.equal(draftName(bad), null, String(bad));
});

test("one draft per session: words and files kept apart", async () => {
  const d = new Drafts(memoryFolder());
  d.set("s1", { text: "for one", files: [F] }, 0);
  d.set("s2", { text: "for two", files: [] }, 0);
  assert.deepEqual(await d.load("s1"), { text: "for one", files: [F] });
  assert.deepEqual(await d.load("s2"), { text: "for two", files: [] });
  assert.deepEqual(await d.load("s3"), { text: "", files: [] });
});

test("written after WRITE_AFTER_MS without changes (debounced), once; an empty draft removes its file", async () => {
  const x = memoryFolder();
  const d = new Drafts(x);
  d.set(ID, { text: "h", files: [] }, 1000);
  d.set(ID, { text: "hello", files: [F] }, 1100);
  await d.flush(1100 + WRITE_AFTER_MS - 1);
  assert.deepEqual(x.calls, []);
  await d.flush(1100 + WRITE_AFTER_MS);
  assert.deepEqual(x.calls, [["write", `${ID}.json`]]);
  assert.deepEqual(JSON.parse(x.files[`${ID}.json`]), { text: "hello", files: [F] });
  await d.flush(99999);
  assert.equal(x.calls.length, 1);
  d.set(ID, { text: "", files: [] }, 100000);
  await d.flush(100000 + WRITE_AFTER_MS);
  assert.deepEqual(x.calls.at(-1), ["remove", `${ID}.json`]);
});

test("flush(…, true) writes at once (a switch to another agent)", async () => {
  const x = memoryFolder();
  const d = new Drafts(x);
  d.set(ID, { text: "now", files: [] }, 5);
  await d.flush(5, true);
  assert.deepEqual(x.calls, [["write", `${ID}.json`]]);
});

test("cleared on send: memory and file", async () => {
  const x = memoryFolder({ [`${ID}.json`]: JSON.stringify({ text: "old", files: [] }) });
  const d = new Drafts(x);
  d.set(ID, { text: "sent", files: [] }, 0);
  await d.clear(ID);
  assert.deepEqual(x.calls, [["remove", `${ID}.json`]]);
  await d.flush(1e9);
  assert.equal(x.calls.length, 1);
  assert.deepEqual(await d.load(ID), { text: "", files: [] });
});

test("another copy's draft is read from its file; a file that's gone (pruned) is left out", async () => {
  const x = memoryFolder({ [`${ID}.json`]: JSON.stringify({ text: "from file", files: [F, { path: "/x/gone.txt", name: "gone.txt" }] }) }, ["/x/gone.txt"]);
  const d = new Drafts(x);
  assert.deepEqual(await d.load(ID), { text: "from file", files: [F] });
  await d.load(ID);
  assert.equal(x.calls.filter((c) => c[0] === "read").length, 1, "a second load read the file again instead of memory");
});

test("a broken or odd file reads as no draft; a key that's no file name stays in memory only", async () => {
  const x = memoryFolder({ [`${ID}.json`]: "{nope", "s9.json": JSON.stringify({ text: 5, files: "x" }) });
  const d = new Drafts(x);
  assert.deepEqual(await d.load(ID), { text: "", files: [] });
  assert.deepEqual(await d.load("s9"), { text: "", files: [] });
  d.set("@t7", { text: "pending", files: [] }, 0);
  await d.flush(1e9);
  assert.equal(x.calls.filter((c) => c[0] !== "read").length, 0);
  assert.deepEqual(await d.load("@t7"), { text: "pending", files: [] });
});

test("memory is capped: past MAX_IN_MEMORY the oldest written drafts go (their files stay)", async () => {
  const x = memoryFolder();
  const d = new Drafts(x);
  for (let i = 0; i <= MAX_IN_MEMORY + 5; i++) d.set(`s${i}`, { text: `t${i}`, files: [] }, i);
  await d.flush(1e9);
  assert.ok(d.mem.size <= MAX_IN_MEMORY);
  assert.deepEqual(await d.load("s0"), { text: "t0", files: [] });
});

test("past MAX_IN_MEMORY a draft not written yet and a key kept only in memory never leave, older than every written one", async () => {
  const d = new Drafts(memoryFolder());
  d.set("u0", { text: "unwritten", files: [] }, 1e9);
  d.set("@t7", { text: "memory only", files: [] }, 0);
  for (let i = 0; i <= MAX_IN_MEMORY + 5; i++) d.set(`s${i}`, { text: `t${i}`, files: [] }, 0);
  await d.flush(WRITE_AFTER_MS);
  await d.load("s-new");
  assert.ok(d.mem.size <= MAX_IN_MEMORY);
  assert.deepEqual(await d.load("u0"), { text: "unwritten", files: [] });
  assert.deepEqual(await d.load("@t7"), { text: "memory only", files: [] });
});

test("load: a change made while the draft's file is being read wins over the file", async () => {
  let release;
  const x = memoryFolder({ [`${ID}.json`]: JSON.stringify({ text: "from file", files: [] }) });
  const read = x.read;
  x.read = (n) => new Promise((done) => { release = () => done(read(n)); });
  const d = new Drafts(x);
  const loading = d.load(ID);
  d.set(ID, { text: "typed meanwhile", files: [] }, 0);
  release();
  assert.deepEqual(await loading, { text: "typed meanwhile", files: [] });
  assert.deepEqual(await d.load(ID), { text: "typed meanwhile", files: [] });
});
