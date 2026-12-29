import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { currentActivity } from "../lib/activity.js";
import { claudeParser } from "../lib/claude-log.js";
import { codexParser } from "../lib/codex-log.js";
import { taskText } from "../lib/children.js";
import { toolSummary } from "../lib/claude-tools.js";

const read = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
const same = (a) => a;

test("currentActivity: no open call; thinking after a person's message or a thought, else null", () => {
  assert.deepEqual(currentActivity(new Map(), "user", same), { key: "thinking" });
  assert.deepEqual(currentActivity(new Map(), "thinking", same), { key: "thinking" });
  assert.equal(currentActivity(new Map(), "other", same), null);
});

test("currentActivity: the newest open call (the last in open, which keeps calls oldest first) decides and goes through settle", () => {
  const a1 = { key: "read", params: { name: "a" } };
  const a2 = { key: "edit", params: { name: "b" } };
  const seen = [];
  const settle = (a) => { seen.push(a); return a; };
  assert.equal(currentActivity(new Map([["1", a1], ["2", a2]]), "user", settle), a2);
  assert.deepEqual(seen, [a2]);
});

const parsers = [
  ["claude", () => claudeParser("s1"), "claude-activity.jsonl",
    '{"type":"user","timestamp":"2026-11-10T09:01:00.000Z","message":{"role":"user","content":"Next"}}'],
  ["codex", () => codexParser(), "codex-activity.jsonl",
    '{"timestamp":"2026-11-10T09:01:00.000Z","type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"Next"}]}}'],
];

for (const [name, make, fixture, userLine] of parsers) {
  test(`${name} parser: two facts() in a row give the same activity object`, () => {
    const p = make();
    for (const l of read(fixture).split("\n")) p.push(l);
    const first = p.facts().activity;
    assert.ok(first, "an activity object, not null");
    assert.equal(p.facts().activity, first);
  });
  test(`${name} parser: after a person's message the activity is thinking`, () => {
    const p = make();
    for (const l of read(fixture).split("\n")) p.push(l);
    p.push(userLine);
    assert.deepEqual(p.facts().activity, { key: "thinking" });
  });
}

test("taskText: whitespace collapses and trims; 400 code points at most", () => {
  assert.equal(taskText(" a\tb\nc "), "a b c");
  assert.equal(taskText("😀".repeat(401)), `${"😀".repeat(399)}…`);
});

test("toolSummary: a long Bash command keeps its head, 200 code points", () => {
  assert.equal(toolSummary({ name: "Bash", input: { command: "x".repeat(300) } }), `${"x".repeat(199)}…`);
});

test("steady keeps the same object while the value is the same, so facts compare by identity (sameFacts)", async () => {
  const { steady } = await import("../lib/activity.js");
  const settle = steady();
  const first = settle({ key: "read", params: { name: "a" } });
  assert.equal(settle({ key: "read", params: { name: "a" } }), first);
  const next = settle({ key: "read", params: { name: "b" } });
  assert.notEqual(next, first);
  assert.equal(settle(null), null);
});

test("oneLine counts code points, so an emoji is never cut in half; a long line ends with …", async () => {
  const { oneLine } = await import("../lib/activity.js");
  assert.equal(oneLine("😀😀😀😀", 3), "😀😀…");
  assert.equal(oneLine(" a \n b ", 10), "a b");
  assert.equal(oneLine(null, 5), "");
});

test("an activity is plain JSON whose key is a suffix of a chat.doing. locale key, its params that key's placeholders", async () => {
  const { toolActivity } = await import("../lib/claude-tools.js");
  const en = (await import("../lib/locales/en.js")).default;
  const ru = (await import("../lib/locales/ru.js")).default;
  const factLines = (v) => {
    if (typeof v === "string") return [v];
    return Array.isArray(v) ? v : Object.values(v).flatMap(factLines);
  };
  const fromSnapshots = ["claude-facts.json", "codex-facts.json"].flatMap((name) => factLines(JSON.parse(read(name))))
    .map((line) => JSON.parse(line)?.activity).filter(Boolean);
  const tools = [["Read", { file_path: "/a" }], ["Edit", { file_path: "/a" }], ["Write", { file_path: "/a" }], ["Read", {}],
    ["Bash", { command: "ls" }], ["Grep", { pattern: "x" }], ["Glob", { pattern: "x" }], ["WebSearch", { query: "q" }],
    ["WebFetch", { url: "https://www.example.com/x" }], ["Agent", { description: "d" }], ["Task", {}], ["TodoWrite", {}],
    ["", {}], ["mcp__srv__do_it", {}]];
  const fromTools = tools.map(([name, input]) => toolActivity({ name, input }));
  const seen = new Set();
  for (const a of [...fromSnapshots, ...fromTools]) {
    assert.deepEqual(JSON.parse(JSON.stringify(a)), a);
    const key = `chat.doing.${a.key}`;
    assert.equal(typeof en[key], "string", key);
    assert.equal(typeof ru[key], "string", key);
    for (const p of Object.keys(a.params ?? {})) assert.ok(en[key].includes(`{${p}}`), `${key} {${p}}`);
    seen.add(a.key);
  }
  for (const k of ["read", "edit", "write", "run", "grep", "glob", "web", "webAny", "fetch", "helper", "helperAny", "plan", "tool", "working", "thinking"]) {
    assert.ok(seen.has(k), k);
  }
});
