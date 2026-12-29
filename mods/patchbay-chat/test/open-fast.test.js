import "./stubs/hooks.mjs";
import { test, before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { state } from "./stubs/ui.mjs";

const { default: Chat } = await import("../main.js");
const { KeptSessions, KEPT_SESSIONS_MAX, KEPT_CHARS_MAX } = await import("../chat/kept.js");
const { adapterFor } = await import("../agents/index.js");
const { CATCH_UP_CAP, QUICK_CAP, PAGE } = await import("../tail.js");
const { SEEN, SESSIONS } = await import("../chat/shared.js");
const { BINDINGS } = await import("../binding.js");

const STOP = new Error("stop");
const ID = { t1: "11111111-1111-4111-8111-111111111111", t2: "22222222-2222-4222-8222-222222222222" };
const CODEX_ID = "33333333-3333-4333-8333-333333333333";
let home, codexLog;
const logs = {};

const userLine = (id, text) => JSON.stringify({ parentUuid: null, isSidechain: false, type: "user", message: { role: "user", content: text }, uuid: id, timestamp: "2026-12-22T09:00:00.000Z" });
const longLog = (name, n, letters) => `${Array.from({ length: n }, (_, i) => userLine(`${name}${i}`, `${name} ${i} ${"x".repeat(letters)}`)).join("\n")}\n`;
const lastWords = (c) => c.conv?.items.at(-1)?.text.slice(0, 5) ?? null;

before(() => {
  home = mkdtempSync(join(tmpdir(), "chat-open-"));
  mkdirSync(join(home, ".claude/projects/-p"), { recursive: true });
  const day = join(home, ".codex/sessions/2026/12/22");
  mkdirSync(day, { recursive: true });
  codexLog = join(day, `rollout-2026-12-22T09-00-00-${CODEX_ID}.jsonl`);
  writeFileSync(codexLog, "{}\n");
  for (const [addr, id] of Object.entries(ID)) logs[addr] = join(home, `.claude/projects/-p/${id}.jsonl`);
});
after(() => rmSync(home, { recursive: true, force: true }));

const sh = (args) => spawnSync("sh", args, { encoding: "utf8", maxBuffer: 64 << 20, env: { ...process.env, HOME: home, CODEX_HOME: join(home, ".codex") } });

let ran;
const scripts = () => ran.map((r) => r.name);

beforeEach(() => {
  ran = [];
  writeFileSync(logs.t1, longLog("a", 5, 10));
  writeFileSync(logs.t2, longLog("b", 5, 10));
  Object.assign(state, { focused: null, sets: [], watchFolder: null, agents: [{ address: "t1", status: "idle" }, { address: "t2", status: "idle" }],
    shared: { [SESSIONS]: { boot: 1, rows: Object.entries(ID).map(([address, id]) => ({ address, id, agent: "claude", bare: false })) } },
    exec: async (cmd, args) => {
      if (cmd !== "sh") return { stdout: "" };
      ran.push({ name: args[2] === "log" ? `log ${args[3]}` : args[2], args });
      return args[2] === "log" || args[2] === "log-of" ? sh(args) : { stdout: "" };
    } });
});

function chatAt(addr, over = {}) {
  const c = Object.create(Chat.prototype);
  c.initState();
  c.initList();
  const box = { value: () => "", set_value() {}, set_rows() {}, focus() {} };
  Object.assign(c, { side: false, shown: true, box, files: [], queues: new Map(), subAct: new Map(), tk: { text: {} }, drafts: { set() {}, flush() {}, clear() {}, load: async () => ({ text: "", files: [] }) },
    sizeBox() {}, stopNoteBack() {}, publishDebug() {}, readHint: async () => {}, readActivity: async () => {}, diagramsFor: async () => {}, thumbsSoon() {},
    located: 0, locate: async () => { c.located++; }, ...over });
  c.addr = addr;
  c.cx = { notify() {}, spawn: (fn) => fn(c.cx), sleep: async () => {} };
  return c;
}

async function turns(c, n) {
  let left = n;
  c.nap = () => (--left > 0 ? Promise.resolve() : Promise.reject(STOP));
  await assert.rejects(c.follow(c.cx), STOP);
}

test("a session opened for the first time shows its last messages from the row the sidebar published, before the slow look through the agent's processes", async () => {
  let shownWhenLocated = null;
  const c = chatAt("t1");
  c.locate = async () => { shownWhenLocated ??= [c.phase, lastWords(c)]; };
  await turns(c, 1);
  assert.deepEqual(shownWhenLocated, ["ready", "a 4 x"]);
  assert.deepEqual(scripts().slice(0, 2), ["log-of", "log newest"]);
});

test("the way back to a session already read draws it in the same turn, with its measured heights, and then reads only what is new", async () => {
  const c = chatAt("t1");
  await turns(c, 1);
  c.heights.set("k", 77);
  c.follow_to("t2");
  assert.equal(c.phase, "finding");
  assert.equal(c.heights.size, 0);
  await turns(c, 1);
  assert.equal(lastWords(c), "b 4 x");
  appendFileSync(logs.t1, `${userLine("a5", "new words")}\n`);
  ran = [];
  c.follow_to("t1");
  assert.deepEqual([c.phase, lastWords(c), c.heights.get("k")], ["ready", "a 4 x", 77]);
  await turns(c, 1);
  assert.equal(lastWords(c), "new w");
  assert.ok(scripts().every((name) => name === "log since"), scripts().join());
});

test("the words that came while another session was open get the divider, and words that come while it is watched do not", async () => {
  const c = chatAt("t1");
  await turns(c, 1);
  c.follow_to("t2");
  await turns(c, 1);
  appendFileSync(logs.t1, `${userLine("a5", "while away")}\n`);
  c.follow_to("t1");
  await turns(c, 1);
  assert.equal(c.newAt, c.conv.items.at(-1).id);
  c.follow_to("t2");
  c.follow_to("t1");
  c.placeSeen();
  await turns(c, 1);
  appendFileSync(logs.t1, `${userLine("a6", "watched")}\n`);
  await turns(c, 1);
  assert.equal(lastWords(c), "watch");
  assert.equal(c.newAt, null);
});

test("a switch while the loop is busy with the session before is taken up at once, never after that session's nap", async () => {
  const order = [];
  const c = chatAt("t1");
  c.locate = async () => { order.push(`locate ${c.addr}`); if (c.addr === "t1") c.follow_to("t2"); };
  c.nap = () => { order.push(`nap ${c.addr}`); return Promise.reject(STOP); };
  await assert.rejects(c.follow(c.cx), STOP);
  assert.deepEqual(order, ["locate t1", "locate t2", "nap t2"]);
});

test("shown again with another session in front: that session is taken before the loop wakes, so no look is spent on the one before, and its last seen message stays as it was left", async () => {
  const c = chatAt("t1");
  await turns(c, 1);
  const seen = JSON.stringify(state.shared[SEEN]);
  Object.assign(c, { shown: false, isShown: () => true, drawnSinceLook: true, takeKeys() {} });
  Object.assign(state, { focused: { terminal: "t2", tab: "tB" } });
  let wokenOn = null;
  c.wakeUp = () => { wokenOn = c.addr; };
  c.watchShown({ notify() {}, timer: { after() {} } });
  assert.deepEqual([c.addr, wokenOn], ["t2", "t2"]);
  assert.equal(JSON.stringify(state.shared[SEEN]), seen);
});

test("a long log: a short page from its end first, then the rest of the usual page, the list still at its end", async () => {
  writeFileSync(logs.t1, longLog("a", 400, 2000));
  const c = chatAt("t1");
  let first = null;
  c.locate = async () => { first ??= [c.phase, c.conv.items.length]; };
  await turns(c, 1);
  assert.equal(first[0], "ready");
  assert.ok(first[1] > 20 && first[1] * 2000 < QUICK_CAP, `${first[1]} messages first`);
  assert.ok(c.conv.items.length >= PAGE);
  assert.deepEqual([c.tail.short, c.pinned, c.stick, c.anchor], [false, true, true, null]);
  assert.deepEqual(scripts().filter((name) => name === "log newest" || name === "log before"), ["log newest", "log before"]);
});

test("the last seen message lies before the short page: the divider waits for the rest of the page", async () => {
  writeFileSync(logs.t1, longLog("a", 400, 2000));
  const whole = chatAt("t1");
  await turns(whole, 1);
  const [seen, next] = whole.conv.items;
  state.shared[SEEN] = { [ID.t1]: { id: seen.id, at: 1 } };
  const c = chatAt("t1");
  let first;
  c.locate = async () => { first ??= [c.newAt, c.placeDue]; };
  await turns(c, 1);
  assert.deepEqual(first, [null, true]);
  assert.equal(c.newAt, next.id);
});

test("the short page holds only one huge line (a tool's output): nothing is called ready until the usual page brings messages", async () => {
  writeFileSync(logs.t1, `${longLog("a", 3, 10)}${userLine("big", "y".repeat(QUICK_CAP + 10))}\n`);
  const c = chatAt("t1");
  let first;
  c.locate = async () => { first ??= c.phase; };
  await turns(c, 1);
  assert.equal(first, "finding");
  assert.deepEqual([c.phase, c.conv.items.length], ["ready", 3]);
});

test("more new words than are worth catching up with: the kept page stays on screen until a fresh one replaces it", async () => {
  const c = chatAt("t1");
  await turns(c, 1);
  c.follow_to("t2");
  appendFileSync(logs.t1, longLog("n", 1200, CATCH_UP_CAP / 1000));
  c.follow_to("t1");
  assert.equal(lastWords(c), "a 4 x");
  await turns(c, 1);
  assert.equal(lastWords(c), "n 119");
});

test("the row is not trusted when the owner chose the conversation by hand, the session has no conversation id yet, or the agent has no quick look", async () => {
  const quick = async (change) => { change(); const c = chatAt("t1"); ran = []; await turns(c, 1); return scripts().includes("log-of"); };
  const row = () => state.shared[SESSIONS].rows[0];
  assert.equal(await quick(() => {}), true);
  assert.equal(await quick(() => { state.shared[BINDINGS] = { t1: { manual: true, id: "x", path: "/x" } }; }), false);
  assert.equal(await quick(() => { state.shared[BINDINGS] = {}; row().bare = true; }), false);
  assert.equal(await quick(() => { Object.assign(row(), { bare: false, agent: "pi" }); }), false);
});

test("the side chat keeps nothing and reads its usual page: its conversation is cut at the question it branched from", async () => {
  const c = chatAt("t1", { side: true });
  c.tail.open(logs.t1);
  c.kind = "claude";
  await c.pull(c.cx);
  assert.equal(ran[0].args.at(-1), String(8 * 1024 * 1024));
  c.keepSession();
  assert.equal(c.kept.byAddr.size, 0);
});

test("a conversation whose earlier page is still coming in is not kept: its records and its messages would not match", async () => {
  const c = chatAt("t1");
  await turns(c, 1);
  c.loadingEarlier = true;
  c.keepSession();
  assert.equal(c.kept.byAddr.size, 0);
});

const entryOf = (chars) => ({ chars, tail: { records: [] }, view: {} });

test("what is kept is bounded, as all mods share one script memory: the oldest go first, by count and by letters, and one too large is not kept at all", () => {
  const kept = new KeptSessions();
  for (let i = 0; i <= KEPT_SESSIONS_MAX; i++) kept.put(`t${i}`, entryOf(10));
  assert.equal(kept.byAddr.size, KEPT_SESSIONS_MAX);
  assert.equal(kept.take("t0"), null);
  kept.put("big", entryOf(KEPT_CHARS_MAX - 15));
  assert.deepEqual([...kept.byAddr.keys()], [`t${KEPT_SESSIONS_MAX}`, "big"]);
  kept.put("huge", entryOf(KEPT_CHARS_MAX + 1));
  assert.deepEqual([...kept.byAddr.keys()], [`t${KEPT_SESSIONS_MAX}`, "big"]);
  assert.equal(kept.take("big").chars, KEPT_CHARS_MAX - 15);
  assert.equal(kept.take("big"), null);
});

test("the quick look finds the log of a Claude and of a Codex conversation by its id, and prints nothing for an unknown one", () => {
  const find = (kind, id) => sh(["-c", adapterFor(kind).logOf, "log-of", id]).stdout.trim();
  assert.equal(find("claude", ID.t1), logs.t1);
  assert.equal(find("codex", CODEX_ID), codexLog);
  assert.equal(find("claude", CODEX_ID), "");
  assert.equal(find("codex", ID.t1), "");
});
