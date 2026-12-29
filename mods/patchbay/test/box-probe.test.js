import "./stubs/hooks.mjs";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { H, resetHost } from "./stubs/ui.mjs";
import { suggestionPossible, afterSpace } from "../lib/box-probe.js";
import { boxWords } from "../lib/sleep-rules.js";

const { default: Patchbay } = await import("../main.js");

const ID = "0a1b2c3d-2222-4222-8333-444455556661";
const LONG_AGO = Date.now() - 9 * 86400000;
const app = mkdtempSync(join(tmpdir(), "pb-probe-"));
const drafts = join(app, "data/patchbay/chat-drafts");
after(() => rmSync(app, { recursive: true, force: true }));
const rule = "─".repeat(20);
const claudeScreen = (words) => ["done", rule, ...words.split("\n").map((l, i) => (i ? `  ${l}` : `❯ ${l}`)), rule].join("\n");

let field, view, session, processes, onKey, keysFail, cx;

const suggests = (words) => ({ typed: "", at: 0, shows() { return this.typed || words; } });
const holds = (typed, at = typed.length) => ({ typed, at, shows() { return this.typed; } });

function pressed(key) {
  const { typed, at } = field;
  if (key === "space") Object.assign(field, { typed: `${typed.slice(0, at)} ${typed.slice(at)}`, at: at + 1 });
  if (key === "backspace") Object.assign(field, { typed: typed.slice(0, Math.max(at - 1, 0)) + typed.slice(at), at: Math.max(at - 1, 0) });
}

function host([verb, , key]) {
  if (verb === "keys") {
    if (keysFail) return { code: 1, stdout: "", stderr: "" };
    pressed(key);
    onKey(key);
    return { code: 0, stdout: "", stderr: "" };
  }
  const shows = field.shows();
  return { code: 0, stdout: shows === null ? "no box here" : claudeScreen(shows), stderr: "" };
}

beforeEach(() => {
  resetHost({ home: "/h", appHome: app });
  rmSync(drafts, { recursive: true, force: true });
  mkdirSync(drafts, { recursive: true });
  [onKey, keysFail, processes] = [() => {}, false, "10 1 claude"];
  session = { id: ID, name: "S", agent: "claude", state: "idle", address: "t1", tab: "tab-t1", shown: false, pinnedAt: 0, lastAt: LONG_AGO,
    cwd: "/h/p1", projectId: null, worldId: null, said: "Done.", children: [] };
  H.terminals = [{ address: "t1", state: "live", labels: { "herdr.tab": "tab-t1" } }];
  H.hcResult = host;
  H.exec = (command) => ({ code: 0, stdout: command === "ps" ? processes : "", stderr: "" });
  H.onRun = (name) => { if (name === "tab.close") H.terminals = []; };
  cx = { notify() {}, sleep: async () => {}, spawn: (f) => f(cx) };
  view = Object.assign(Object.create(Patchbay.prototype), { role: "sidebar", loaded: true, pidsOk: true, config: { language: "en", worlds: [], sleepAfter: "h4" },
    store: { version: 1, records: {} }, dirty: false, saving: false, live: [{ id: ID, address: "t1", pid: 10, agent: "claude", cwd: "/h/p1", dir: "/h/p1" }],
    logs: new Map([[ID, { path: `/h/.claude/projects/-h-p1/${ID}.jsonl`, read: true, facts: {} }]]) });
  view.sessions = () => (H.terminals.length ? [session] : []);
  view.tick = () => {};
  view.flush = async () => { view.dirty = false; };
});

const keys = () => H.hcs.filter(([verb]) => verb === "keys").map((args) => args[2]);
const slept = () => H.runs.some(([name]) => name === "tab.close");

test("a session whose box holds only Claude's suggestion goes to sleep, on its own and by hand", async () => {
  for (const asked of [false, true]) {
    H.terminals = [{ address: "t1", state: "live", labels: { "herdr.tab": "tab-t1" } }];
    [H.runs.length, H.hcs.length, view.boxProbes] = [0, 0, new Map()];
    field = suggests("yes, run the tests");
    await view.putToSleep(ID, cx, asked);
    assert.deepEqual([slept(), keys(), field.typed], [true, ["space", "backspace"], ""]);
  }
});

const DRAFTS = [["one line", "half a thought", 14], ["the cursor in the middle", "half a thought", 4], ["several lines", "abc\ndef\nghi", 11],
  ["several lines, the cursor inside", "abc\ndef\nghi", 5], ["the cursor at the very start", "abc\ndef", 0]];
for (const [what, words, at] of DRAFTS) {
  test(`a draft keeps the session awake and stays letter for letter: ${what}`, async () => {
    field = holds(words, at);
    assert.equal(await view.putToSleep(ID, cx), false);
    assert.deepEqual([slept(), keys(), field.typed, field.at], [false, ["space", "backspace"], words, at]);
  });
}

const UNTOUCHED = [
  ["a working session", () => { session.state = "working"; }],
  ["a session waiting for an answer or a permission", () => { session.state = "waiting"; }],
  ["a session on the screen, by hand too", () => { session.shown = true; }],
  ["a draft in the chat", () => writeFileSync(join(drafts, `${ID}.json`), "{}")],
  ["a command in the background", () => { processes += "\n11 10 /bin/zsh -c source /h/.claude/shell-snapshots/s.sh && sleep 900"; }],
  ["a process list without the session", () => { processes = ""; }],
  ["another terminal in its tab", () => { H.terminals.push({ address: "t2", state: "live", labels: { "herdr.tab": "tab-t1" } }); }],
  ["a folder it could not wake in", () => { view.logs.get(ID).path = "/h/.claude/projects/-elsewhere/x.jsonl"; }],
  ["a screen without the box", () => { field = suggests(null); }],
  ["an empty box, which needs no key", () => { field = holds(""); }],
  ["an open command list", () => { field = holds("/mo"); }],
  ["a menu that looks like the box", () => { field = holds("1. Yes, I trust this folder\n2. No, exit"); }],
];
for (const [what, arrange] of UNTOUCHED) {
  test(`no key is pressed: ${what}`, async () => {
    field = suggests("yes, run the tests");
    arrange();
    for (const asked of [false, true]) if (H.terminals.length) await view.putToSleep(ID, cx, asked);
    assert.deepEqual(keys(), []);
  });
}

test("no recorded dialog, menu or question of any agent reads as words in Claude's box", () => {
  const screens = new URL("../../patchbay-chat/test/fixtures/screens/", import.meta.url);
  const dialogs = readdirSync(screens).filter((name) => /^claude-(ask|permission|model-list|model-question|switch-dialog)/.test(name));
  assert.ok(dialogs.length >= 10);
  for (const name of dialogs) assert.equal(boxWords("claude", readFileSync(new URL(name, screens), "utf8")), null, name);
});

test("the folder trust dialog, recorded live, has no box to press a key in", async () => {
  const dialog = ["─".repeat(60), " Trust this folder?", " /h/p1", " Files here can run code without asking. Learn more", " ❯ No, exit", "   Yes, I trust this folder",
    " enter to confirm · esc to cancel"].join("\n");
  assert.equal(boxWords("claude", dialog), null);
  H.hcResult = ([verb]) => ({ code: 0, stdout: verb === "read" ? dialog : "", stderr: "" });
  await view.putToSleep(ID, cx);
  assert.deepEqual([slept(), keys()], [false, []]);
});

test("the same words in an untouched session get one key press, however often it is looked at", async () => {
  field = holds("half a thought");
  for (let n = 0; n < 4; n++) await view.putToSleep(ID, cx);
  assert.deepEqual(keys(), ["space", "backspace"]);
  field = holds("another thought");
  await view.putToSleep(ID, cx);
  assert.equal(keys().length, 4);
  session.lastAt += 1000;
  await view.putToSleep(ID, cx);
  assert.equal(keys().length, 6);
});

test("a session the owner opens after the space stays awake, and no letter of theirs is taken", async () => {
  field = suggests("yes, run the tests");
  onKey = () => { session.shown = true; };
  await view.putToSleep(ID, cx, true);
  assert.deepEqual([slept(), keys()], [false, ["space"]]);
});

test("words that appeared after the space keep the session awake, and no letter of them is taken", async () => {
  field = suggests("yes, run the tests");
  onKey = () => { field = holds(" no, wait"); };
  await view.putToSleep(ID, cx);
  assert.deepEqual([slept(), keys(), field.typed], [false, ["space"], " no, wait"]);
});

test("words that appeared after the backspace keep the session awake", async () => {
  field = suggests("yes, run the tests");
  onKey = (key) => { if (key === "backspace") field = holds("no, wait"); };
  await view.putToSleep(ID, cx);
  assert.deepEqual([slept(), field.typed], [false, "no, wait"]);
});

test("a screen that cannot be read after the space: the space is taken back and the session stays awake", async () => {
  for (const asked of [false, true]) {
    [H.hcs.length, view.boxProbes] = [0, new Map()];
    field = holds("half a thought");
    const shows = field.shows;
    onKey = (key) => { field.shows = key === "space" ? () => null : shows; };
    await view.putToSleep(ID, cx, asked);
    assert.deepEqual([slept(), keys(), field.typed], [false, ["space", "backspace"], "half a thought"]);
  }
});

test("a session that began to work after the space is neither typed into again nor put to sleep", async () => {
  field = suggests("yes, run the tests");
  onKey = () => { session.state = "working"; };
  await view.putToSleep(ID, cx);
  assert.deepEqual([slept(), keys()], [false, ["space"]]);
});

test("a key that did not go in leaves the session awake", async () => {
  field = suggests("yes, run the tests");
  keysFail = true;
  await view.putToSleep(ID, cx, true);
  assert.equal(slept(), false);
});

test("only Claude is known to suggest the next message: other agents get no key", () => {
  assert.deepEqual(["claude", "codex", "opencode", "antigravity", "pi"].filter((agent) => suggestionPossible(agent, "words")), ["claude"]);
});

test("what the box shows after the space", () => {
  assert.deepEqual([afterSpace("ab cd", ""), afterSpace("ab cd", "ab  cd"), afterSpace("abcd", "ab\ncd"), afterSpace("ab", "abx"), afterSpace("ab", null)],
    ["suggestion", "draft", "draft", "changed", "unreadable"]);
});
