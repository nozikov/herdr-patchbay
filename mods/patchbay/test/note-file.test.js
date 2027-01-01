import "./stubs/hooks.mjs";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { H, resetHost } from "./stubs/ui.mjs";

const io = await import("../io.js");
const dir = mkdtempSync(join(tmpdir(), "pb-note-file-"));
after(() => rmSync(dir, { recursive: true }));

const WRITERS = [["loop-errors.json", io.writeLoopErrors], ["perf.json", io.writePerf]];
const at = (name) => join(io.dataDir(), name);
const answer = (code) => ({ code, stdout: "", stderr: "" });
const move = (args) => { renameSync(args.at(-2), args.at(-1)); return answer(0); };
let moves, wrote;

beforeEach(() => {
  rmSync(join(dir, "data"), { recursive: true, force: true });
  resetHost({ appHome: dir, home: join(dir, "home") });
  mkdirSync(io.dataDir(), { recursive: true });
  [moves, wrote] = [[], []];
  H.exec = async (command, args) => { moves.push(args); wrote.push(readFileSync(args.at(-2), "utf8")); return move(args); };
});

for (const [name, write] of WRITERS) {
  test(`${name}: writes asked for together go one at a time, the last text stands whole and nothing is left beside`, async () => {
    let atOnce = 0, most = 0;
    const plain = H.exec;
    H.exec = async (...call) => {
      most = Math.max(most, ++atOnce);
      await new Promise((resolve) => { setTimeout(resolve, 5); });
      try { return await plain(...call); } finally { atOnce--; }
    };
    const long = JSON.stringify([1, "x".repeat(200000)]), short = JSON.stringify([2]);
    await Promise.all([write(long), write(JSON.stringify(["between"])), write(short)]);
    assert.deepEqual([most, readFileSync(at(name), "utf8"), wrote, readdirSync(io.dataDir())], [1, short, [long, short], [name]]);
  });

  test(`${name}: a broken file does not stop the next write`, async () => {
    writeFileSync(at(name), '[\n {\n  "at": 1\n }\n] {\n  "at": 2\n }\n]');
    await write("[3]");
    assert.equal(readFileSync(at(name), "utf8"), "[3]");
  });

  test(`${name}: a write that fails keeps the file that was, leaves nothing beside and lets the next one go`, async () => {
    writeFileSync(at(name), "[1]");
    const plain = H.exec;
    for (const fails of [async () => answer(1), async () => { throw new Error("no more tasks"); }]) {
      H.exec = fails;
      await write("[2]");
      assert.deepEqual([readFileSync(at(name), "utf8"), readdirSync(io.dataDir())], ["[1]", [name]]);
    }
    H.exec = plain;
    await write("[3]");
    assert.equal(readFileSync(at(name), "utf8"), "[3]");
  });
}

test("a write Herdr cut in the middle holds the next ones only for a while, and its late end still leaves a whole file", async (c) => {
  c.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const plain = H.exec;
  let finish;
  H.exec = (_command, args) => new Promise((resolve) => { finish = () => resolve(move(args)); });
  const cut = io.writeLoopErrors("[1]");
  while (!finish) await new Promise((resolve) => { setImmediate(resolve); });
  H.exec = plain;
  await io.writeLoopErrors("[2]");
  assert.deepEqual(moves, []);
  c.mock.timers.tick(20000);
  await io.writeLoopErrors("[3]");
  assert.deepEqual([readFileSync(at("loop-errors.json"), "utf8"), moves.length], ["[3]", 1]);
  finish();
  await cut;
  assert.doesNotThrow(() => JSON.parse(readFileSync(at("loop-errors.json"), "utf8")));
});

test("what a cut write left beside is removed at the start, and only that", async () => {
  const kept = ["loop-errors.json", "owner-asks.json.tmp", "perf.json", "perf.json.bak"];
  for (const name of [...kept, "loop-errors.json.19a-3f.tmp", "perf.json.19a-3f.tmp"]) writeFileSync(at(name), "[]");
  await io.removeCutWrites();
  assert.deepEqual(readdirSync(io.dataDir()).sort(), kept);
});
