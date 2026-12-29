import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { kindOf, adapterFor } from "../agents/index.js";
import { argvFor, menuFor, current, keptFlags, rowFor, programFor } from "../agent.js";
import { Conversation } from "../conversation.js";
import { efforts, parseDefaults, menu } from "../agents/pi/config.js";
import { find } from "../agents/pi/sessions.js";

const pi = adapterFor("pi");
const lines = readFileSync(new URL("./fixtures/pi/pi-basic.jsonl", import.meta.url), "utf8").split("\n").filter(Boolean);

test("pi is a chat kind: Herdr's app and the foreground name both map to it", () => {
  assert.equal(kindOf("pi", "zsh"), "pi");
  assert.equal(kindOf(null, "pi"), "pi");
  assert.equal(pi.kind, "pi");
  assert.equal(pi.program, "pi");
  assert.equal(pi.name, "Pi");
  assert.equal(pi.bindsConversations, true);
  assert.equal(pi.window(null), null);
  assert.deepEqual(efforts, ["off", "minimal", "low", "medium", "high", "xhigh", "max"]);
});

test("pi's argv resumes by --session and re-sets model and thinking; an empty catalog gives an empty menu", () => {
  assert.deepEqual(argvFor("pi", "s1", { model: "m", effort: "high" }, []), ["pi", "--model", "m", "--thinking", "high", "--session", "s1"]);
  assert.deepEqual(menuFor("pi", {}), { agent: "pi", name: "Pi", models: [] });
  assert.deepEqual(current("pi", ["pi", "--model", "gpt-5", "--thinking", "low"], {}, {}), { agent: "pi", model: "gpt-5", alias: null, effort: "low" });
  assert.equal(rowFor("pi", { model: "m" }), "m");
  assert.equal(programFor("pi", ["/x/pi"]), "/x/pi");
});

test("keptFlags: a session or model flag is re-set by argv, a name and a bare flag survive a restart", () => {
  assert.deepEqual(keptFlags("pi", ["pi", "--name", "x", "--verbose"]), ["--name", "x", "--verbose"]);
  assert.deepEqual(keptFlags("pi", ["pi", "--model", "m", "--continue"]), []);
});

test("the chat reads a pi log: the person's words and the reply, a tool call is a step, a result closes it", () => {
  const c = new Conversation("pi");
  let off = 0;
  for (const line of lines) { c.feedOne({ off, kind: "line", data: line }); off += Buffer.byteLength(line) + 1; }
  const kinds = c.items.map((x) => (x.note ? "note" : x.kind));
  assert.deepEqual(kinds, ["user", "note", "tools", "agent"]);
  assert.equal(c.items[0].text, "Where is the ISBN table?");
  assert.equal(c.items[2].steps[0].lines[0].key, "tool.used");
  assert.equal(c.items[3].text, "The ISBN table is BOOK_EDITIONS.");
  assert.deepEqual([c.meta.model, c.meta.used], ["Some-Model", undefined]);
});

test("parseDefaults reads the catalog store and settings: id, name, per-model levels, default model and thinking", () => {
  const store = { a: { models: [
    { id: "m1", name: "M One", reasoning: true, thinkingLevelMap: { low: "low", high: "high", max: "max" } },
    { id: "m2", name: "M Two", reasoning: true },
    { id: "m3", name: "M Three", reasoning: false },
  ] }, b: { models: [{ id: "m4", name: "M Four", thinkingLevelMap: { off: null, medium: "medium" } }] } };
  const settings = { defaultModel: "m1", defaultThinkingLevel: "high", modelThinkingLevels: { "a/m1": "max" } };
  const d = parseDefaults({ store: JSON.stringify(store), settings: JSON.stringify(settings) });
  assert.deepEqual([d.model, d.effort], ["m1", "high"]);
  assert.deepEqual(d.models, [
    { id: "m1", name: "M One", provider: "a", efforts: ["low", "high", "max"], defaultEffort: "max" },
    { id: "m2", name: "M Two", provider: "a", efforts, defaultEffort: null },
    { id: "m3", name: "M Three", provider: "a", efforts: [], defaultEffort: null },
    { id: "m4", name: "M Four", provider: "b", efforts: ["medium"], defaultEffort: null },
  ]);
});

test("the model menu shows every model from the catalog, an empty one is empty", () => {
  const models = ["a", "b", "c", "d", "e", "f", "g"].map((id) => ({ id, name: id, efforts: [], defaultEffort: null }));
  assert.deepEqual(menu({ models }, "Pi", "g").models.map((m) => m.id), ["a", "b", "c", "d", "e", "f", "g"]);
  assert.deepEqual(menu({}, "Pi", null).models, []);
});

test("pi switches the model and thinking with slash commands, without a restart", async () => {
  const sentFor = async (pick) => { const sent = []; const r = await pi.switchModel({ send: async (w) => { sent.push(w); } }, pick); return [sent, r]; };
  assert.deepEqual(await sentFor({ model: "claude-sonnet-5-5", effort: "high" }),
    [["/model claude-sonnet-5-5", "/thinking high"], { ok: true, meta: { model: "claude-sonnet-5-5", effort: "high" } }]);
  assert.deepEqual((await sentFor({ model: "m", effort: null }))[0], ["/model m"]);
});

test("pi's find lists the cwd's session dir and takes the newest file", () => {
  const home = mkdtempSync(join(tmpdir(), "pb-pi-"));
  try {
    const dir = join(home, ".pi/agent/sessions/--Users-a-p--");
    mkdirSync(dir, { recursive: true });
    const old = join(dir, "2026-11-13T06-18-34-587Z_01a1d38e-d0da-7752-812b-d7823cd6c2ff.jsonl");
    const fresh = join(dir, "2026-11-20T13-15-49-350Z_01a1f919-54e5-7338-a9da-578357c707b5.jsonl");
    writeFileSync(old, ""); writeFileSync(fresh, "");
    utimesSync(old, new Date(2026, 10, 13), new Date(2026, 10, 13));
    utimesSync(fresh, new Date(2026, 10, 20), new Date(2026, 10, 20));
    const run = (cwd) => spawnSync("sh", ["-c", find, "chat", "1", cwd], { encoding: "utf8", env: { ...process.env, HOME: home } }).stdout.trim();
    assert.equal(run("/Users/a/p"), fresh);
    assert.equal(run("/Users/empty"), "");
  } finally { rmSync(home, { recursive: true, force: true }); }
});

