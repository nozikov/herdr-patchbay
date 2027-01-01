import "./stubs/hooks.mjs";
import { test, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { H, resetHost } from "./stubs/ui.mjs";
import { hostClock } from "./stubs/host-clock.mjs";
import { execShellAtOnce, slateHome } from "./slate-kit.mjs";
import { CLEAN_MOVE_TURN_MS, CLEAN_POLL_MS, CLEAN_READY_MS, CLEAN_TURN_MS } from "../lib/clean-slate.js";
import { CLEAN_SLATE_NOTE, NOTEBOOK_READY, cleanSlateAgain, cleanSlateFirst, cleanSlateMove } from "../lib/clean-slate-texts.js";
import { coordinatorPermits } from "../lib/coordinator-permits.js";
import { CLEAN_TRIES } from "../lib/clean-slate-auto.js";
import { ownerWrote } from "../lib/owner-words.js";

const { default: Patchbay } = await import("../main.js");
const { dropLostSlates, spawnCleanSlate } = await import("../roles/clean-slate.js");
const { holdSession } = await import("../roles/update-hold.js");
const home = slateHome();
const NOW = Date.UTC(2027, 0, 1, 10), DONE = `Done.\n${NOTEBOOK_READY}`;
const BIG = "я".repeat(14200), SMALL = "# Notebook\n- \"Gateway retries\": notes/gateway.md\n";
const TOO_BIG = { file: "notes/index.md", chars: 14200, max: 10000 };
const MEMORY = `${home.root}/.claude/projects/${home.folder.replace(/[^A-Za-z0-9]/g, "-")}/memory`;
const ok = { code: 0, stdout: "", stderr: "" };
mock.timers.enable({ apis: ["Date"], now: NOW });
after(() => mock.timers.reset());

const RULE = "─".repeat(40);
const screen = (words) => `${RULE}\n❯ ${words}\n${RULE}\n  ? for shortcuts`;
const styled = (words) => screen(`${suggests ? "\u001b[2m" : "\u001b[39m"}${words}\u001b[0m`).replaceAll("\n", "\r\n");
let clock, view, sessions, facts, box, suggests;
const sends = () => H.hcs.filter(([verb]) => verb === "send").map((args) => args.at(-1));
const notices = () => H.notified.filter((n) => n.level !== "info").map((n) => [n.level, n.title, n.body]);

function setUp(over) {
  mock.timers.setTime(NOW);
  resetHost(home.begin(over));
  clock = hostClock();
  [box, suggests] = ["", false];
  sessions = [{ id: "c1", agent: "claude", address: "t1", name: "C", state: "idle", coordinates: "fw", closed: false, children: [] }];
  facts = { inputs: 7, lastAssistantText: "Green.", lastAssistantAt: NOW - 1000, lastUserAt: NOW - 2000, tasks: [] };
  H.exec = (command, args) => (command === "ps" ? { ...ok, stdout: "10 1 claude" } : execShellAtOnce(command, args));
  H.hcResult = (args) => {
    if (args[0] === "read") return { ...ok, stdout: screen(box) };
    if (args[0] === "exec") return { ...ok, stdout: styled(box) };
    if (args.at(-1) === "/clear") sessions[0] = { ...sessions[0], id: "c2" };
    return ok;
  };
  view = Object.assign(Object.create(Patchbay.prototype), {
    role: "sidebar", loaded: true, pidsOk: true, config: { language: "ru", worlds: [{ id: "fw", name: "Eastley", projects: [] }] },
    store: { version: 1, records: { c1: { slateTried: "c1", slateTries: 1 } } }, cleanSlates: new Map(), live: [{ id: "c1", address: "t1", pid: 10, agent: "claude" }],
    sessions: () => sessions, request() {}, publish() {}, logs: { get: () => ({ facts }) }, flush: async () => {} });
}
beforeEach(() => setUp());

async function begin(auto = false) {
  if (auto) spawnCleanSlate(view, sessions[0], clock.cx, true);
  else view.cleanSlate("c1", clock.cx);
  await clock.settle();
}

async function answers(text, notes = {}) {
  for (const [name, words] of Object.entries(notes)) home.write(name, words);
  facts = { ...facts, inputs: facts.inputs + 1, lastUserAt: Date.now(), lastAssistantAt: Date.now() + 1, lastAssistantText: text };
  view.store.records.c1 = { ...view.store.records.c1, finishedAt: Date.now() + 1 };
  await clock.advance(CLEAN_POLL_MS * 3 + (text === DONE ? 0 : CLEAN_READY_MS));
}

test("a notebook put in order on the second asking begins the new conversation, and the repeat names what is wrong", async () => {
  home.write("notes/index.md", BIG);
  await begin();
  await answers(DONE);
  assert.deepEqual(sends(), [CLEAN_SLATE_NOTE, cleanSlateAgain([TOO_BIG], true)]);
  assert.match(sends()[1], /- notes\/index\.md has 14200 characters; at most 10000\.\nPut this right/);
  await answers(DONE, { "notes/index.md": SMALL });
  assert.deepEqual(sends().slice(2), ["/clear", cleanSlateFirst(null)]);
  assert.deepEqual(notices(), []);
});

test("an automatic run whose notebook stays too big after two repeats keeps the conversation, tells once and never tries it again", async () => {
  home.write("notes/index.md", BIG);
  await begin(true);
  for (let n = 0; n < 4; n++) await answers(DONE);
  assert.deepEqual([sends().length, sends().includes("/clear")], [3, false]);
  assert.deepEqual(notices(), [["error", "«Eastley»: чистый лист не начат", "Тетрадь велика: 14\u00a0200 знаков из 10\u00a0000"]]);
  assert.equal(view.store.records.c1.slateTries, CLEAN_TRIES);
  assert.equal(view.cleanSlates.size, 0);
});

test("the owner's own clean slate is not stopped by the size: it goes on and says the copy is kept", async () => {
  home.write("notes/index.md", BIG);
  await begin();
  for (let n = 0; n < 3; n++) await answers(DONE);
  assert.deepEqual([sends().length, sends()[3]], [5, "/clear"]);
  assert.deepEqual(notices(), [["warning", "«Eastley»: начат чистый лист", "Тетрадь велика, копия в архиве"]]);
  assert.equal(home.read(`notes/archive/copies/${home.copies()[0]}`), BIG);
});

test("lasting notes that are too big are named by their own file", async () => {
  home.write("notes/world.md", "x".repeat(8001));
  await begin(true);
  for (let n = 0; n < 3; n++) await answers(DONE);
  assert.match(sends()[1], /- notes\/world\.md has 8001 characters; at most 8000\./);
  assert.deepEqual(notices()[0].slice(1), ["«Eastley»: чистый лист не начат", "Постоянные записи тетради велики: 8\u00a0001 знаков из 8\u00a0000"]);
});

test("an emptied notebook stops the owner's clean slate too: the new conversation would know nothing", async () => {
  home.write("notes/index.md", SMALL);
  await begin();
  for (let n = 0; n < 3; n++) await answers(DONE, { "notes/index.md": " \n" });
  assert.equal(sends().includes("/clear"), false);
  assert.match(sends()[1], /- notes\/index\.md is empty or missing\./);
  assert.deepEqual(notices()[0].slice(1), ["«Eastley»: чистый лист не начат", "Тетрадь пуста"]);
});

test("an answer without the ready line is asked again with the sizes in one message", async () => {
  home.write("notes/index.md", BIG);
  await begin(true);
  await answers("A brief is missing.");
  assert.equal(sends()[1], cleanSlateAgain([TOO_BIG], false));
  assert.match(sends()[1], /Your answer did not end with the line NOTEBOOK READY/);
  await answers("Still missing.");
  await answers("Still missing.");
  assert.equal(sends().length, 3);
  assert.match(notices()[0][1], /не подтвердил, что тетрадь готова.*Сам больше не попробует/);
});

test("the owner's words between two repeats stop the run", async () => {
  home.write("notes/index.md", BIG);
  await begin();
  await answers(DONE);
  H.shared["patchbay.chat.wrote"] = { t1: Date.now() };
  await answers(DONE, { "notes/index.md": SMALL });
  assert.equal(sends().length, 2);
  assert.match(notices()[0][1], /пришло новое сообщение/);
});

test("both files are copied whole before anything is asked, each time under a new name", async () => {
  home.write("notes/index.md", BIG);
  home.write("notes/world.md", "lasting");
  await begin();
  const [index, world] = home.copies();
  assert.match(index, /^\d{4}-\d\d-\d\d-\d{6}-index\.md$/);
  assert.deepEqual([home.read(`notes/archive/copies/${index}`), home.read(`notes/archive/copies/${world}`)], [BIG, "lasting"]);
});

test("without a copy nothing is asked of the coordinator", async (run) => {
  run.mock.method(console, "log", () => {});
  writeFileSync(home.at("notes/archive"), "a file where the folder should be");
  await begin();
  assert.deepEqual(sends(), []);
  assert.match(notices()[0][1], /не удалось сохранить копию тетради/);
});

test("the first clean slate after the update asks to split the notebook, gives it twenty minutes and is remembered when the new conversation begins", async () => {
  setUp({ isMoved: false });
  await begin();
  assert.deepEqual(sends(), [cleanSlateMove(MEMORY)]);
  sessions[0].state = "working";
  await clock.advance(CLEAN_TURN_MS + CLEAN_POLL_MS);
  assert.equal(view.cleanSlates.size, 1);
  assert.ok(view.cleanSlates.get("t1").until > NOW + CLEAN_MOVE_TURN_MS);
  assert.deepEqual(home.moved(), []);
  sessions[0].state = "idle";
  await answers(DONE, { "notes/world.md": "lasting", "notes/index.md": SMALL });
  assert.deepEqual([sends()[1], home.moved()], ["/clear", ["fw"]]);
});

test("a split that did not fit is not taken for done: the next clean slate asks for it again", async () => {
  setUp({ isMoved: false });
  home.write("notes/index.md", BIG);
  await begin();
  for (let n = 0; n < 3; n++) await answers(DONE);
  assert.deepEqual([sends()[3], home.moved()], ["/clear", []]);
});

test("live sessions the coordinator started and the notebook does not name are told to the new conversation", async () => {
  const worker = (id, name, over = {}) => ({ id, name, state: "working", startedBy: "fw", startedFrom: "c1", address: id, closed: false, ...over });
  sessions.push(worker("s1", "Gateway  retries"), worker("s2", "Report page"), worker("s3", "Its helper", { startedFrom: "s2" }),
    worker("s4", "Closed", { closed: true }), worker("s5", "The owner's", { startedBy: null }));
  await begin();
  await answers(DONE, { "notes/index.md": SMALL });
  assert.equal(sends().at(-1), cleanSlateFirst(null, false, ["Report page"]));
  assert.match(sends().at(-1), /the notebook does not name: "Report page"\. Look at them/);
});

test("the owner's unfinished text in the terminal refuses their own clean slate before anything is asked, a suggestion does not", async () => {
  box = "my unfinished words";
  await begin();
  assert.deepEqual([sends(), view.cleanSlates.size], [[], 0]);
  assert.deepEqual(notices(), [["warning", "«Eastley»: чистый лист не начат", "Допишите свой текст в терминале"]]);
  suggests = true;
  await begin();
  assert.deepEqual(sends(), [CLEAN_SLATE_NOTE]);
});

test("text typed in the terminal while the notebook was put in order keeps /clear out of it", async () => {
  await begin();
  box = "wait";
  await answers(DONE);
  assert.deepEqual(sends(), [CLEAN_SLATE_NOTE]);
  assert.equal(notices()[0][2], "Допишите свой текст в терминале");
});

test("an automatic run does not repeat its asking into the owner's text, and says nothing", async () => {
  home.write("notes/index.md", BIG);
  await begin(true);
  box = "wait";
  await answers(DONE);
  assert.deepEqual([sends().length, notices(), view.store.records.c1.slateTried], [1, [], null]);
});

const unpainted = () => {
  const was = H.hcResult;
  let isSpaced = false;
  H.hcResult = (args) => {
    if (args[0] === "exec") return { ...ok, code: 1 };
    if (args[0] === "keys") { isSpaced = args[2] === "space"; return ok; }
    return args[0] === "read" && isSpaced ? { ...ok, stdout: screen("") } : was(args);
  };
};

test("without colours the agent's suggestion on an open tab does not refuse the owner's clean slate, at the first look or the next", async () => {
  home.write("notes/index.md", BIG);
  box = "run the tests"; sessions[0].shown = true;
  unpainted();
  await begin();
  await clock.advance(5000);
  assert.deepEqual([sends(), notices()], [[CLEAN_SLATE_NOTE], []]);
  await answers(DONE);
  await clock.advance(5000);
  assert.equal(sends().length, 2);
});

test("an automatic run stopped by a permission it asked for spends its try, and says why", async () => {
  await begin(true);
  sessions[0].state = "waiting";
  await clock.advance(3000);
  assert.equal(view.store.records.c1.slateTried, "c1");
  assert.match(notices()[0][1], /спросил разрешения посреди просьбы/);
});

test("the move names the agent's own memory folder, and asking for permissions does not stop at reading it", () => {
  assert.ok(cleanSlateMove(MEMORY).includes(`(${MEMORY})`));
  const { allow } = JSON.parse(coordinatorPermits({ projects: [] }, home.folder, home.root)).permissions;
  assert.ok(allow.includes(`Read(/${MEMORY}/**)`));
});

test("a mark of the split that never ends does not keep the first message from the new conversation", async () => {
  setUp({ isMoved: false });
  await begin();
  H.hangWrites = 1;
  await answers(DONE, { "notes/index.md": SMALL });
  assert.deepEqual(sends().slice(1), ["/clear", cleanSlateFirst(null)]);
  await clock.advance(15000);
  assert.deepEqual([view.cleanSlates.size, notices()], [0, []]);
});

test("a notebook that cannot be read in time stops the run and is not called empty", async (run) => {
  run.mock.method(console, "log", () => {});
  await begin();
  const was = H.exec;
  H.exec = (command, args, options) => {
    if (!/index\.md$/.test(String(args.at(-1)))) return was(command, args);
    assert.ok(options.timeout > 0);
    throw new Error("took longer");
  };
  await answers(DONE);
  assert.equal(sends().length, 1);
  assert.match(notices()[0][1], /тетрадь не прочиталась/);
});

test("the owner's text that appears before the first asking of an automatic run keeps it out", async () => {
  const was = H.exec;
  H.exec = (command, args) => { if (command === "sh") box = "my unfinished words"; return was(command, args); };
  await begin(true);
  assert.deepEqual([sends(), notices()], [[], []]);
});

test("a repeat answered faster than anyone looks is an answer, not a request nobody took up", async () => {
  home.write("notes/index.md", BIG);
  await begin(true);
  await answers(DONE);
  home.write("notes/index.md", SMALL);
  facts = { ...facts, inputs: facts.inputs + 1, lastUserAt: Date.now(), lastAssistantAt: Date.now(), lastAssistantText: DONE, turnState: "ended" };
  await clock.advance(CLEAN_POLL_MS * 5);
  assert.equal(sends()[2], "/clear");
});

test("a run whose hold is over asks nothing more and clears nothing, and says so", async () => {
  for (const isDropped of [true, false]) {
    setUp();
    await begin();
    sessions[0].state = "working"; await clock.advance(3000);
    sessions[0].state = "idle";
    facts = { ...facts, inputs: 8, lastUserAt: Date.now(), lastAssistantAt: Date.now() + 1, lastAssistantText: DONE };
    view.store.records.c1 = { ...view.store.records.c1, finishedAt: Date.now() + 1 };
    mock.timers.setTime(Date.now() + 3600000);
    if (isDropped) dropLostSlates(view);
    await clock.advance(10000);
    assert.deepEqual([sends(), view.cleanSlates.size], [[CLEAN_SLATE_NOTE], 0]);
    assert.match(notices()[0][1], /компьютер спал/);
  }
});

test("the owner's words typed in the terminal while the ready line is awaited are named as the reason", async () => {
  await begin();
  facts = { ...facts, inputs: 8, lastUserAt: Date.now(), lastAssistantAt: Date.now() + 1, lastAssistantText: "x" };
  view.store.records.c1.finishedAt = Date.now() + 1;
  facts = { ...facts, inputs: 9, lastUserAt: Date.now() + 2 };
  await clock.advance(CLEAN_READY_MS + 5000);
  assert.match(notices()[0][1], /пришло новое сообщение/);
});

test("the request keeps the owner's conditions, lists few questions and makes no idea of a tracker task", () => {
  for (const text of [CLEAN_SLATE_NOTE, cleanSlateMove(MEMORY)]) {
    for (const rule of [/in the owner's words, with conditions and dates; in doubt, not allowed/, /a rule keeps its condition/, /only what holds up work now/, /"Ask later"/,
      /A task the tracker has: keep its number, no idea/, /the nearest with their conditions/]) assert.match(text, rule);
  }
});

test("a turn whose end the log shows before Herdr takes its working state off is waited for, not called busy", async () => {
  for (const auto of [true, false]) {
    setUp();
    await begin(auto);
    sessions[0].state = "working";
    await clock.advance(5000);
    facts = { ...facts, inputs: 8, lastUserAt: Date.now() - 4000, lastAssistantAt: Date.now(), lastAssistantText: DONE, turnState: "ended" };
    await clock.advance(1500);
    sessions[0].state = "idle";
    view.store.records.c1 = { ...view.store.records.c1, finishedAt: Date.now() };
    await clock.advance(5000);
    assert.deepEqual([sends()[1], notices()], ["/clear", []]);
  }
});

test("a move to a new version whose hold ran out is not told as a failed clean slate", () => {
  holdSession(view, { sessionId: "c1", address: "t1", worldId: "fw", to: "2.2" });
  mock.timers.setTime(Date.now() + 3600000);
  dropLostSlates(view);
  assert.deepEqual([view.cleanSlates.size, H.notified], [0, []]);
});

test("none of these messages counts as the owner's words", () => {
  for (const text of [cleanSlateMove(MEMORY), cleanSlateMove(), CLEAN_SLATE_NOTE, cleanSlateAgain([TOO_BIG], false), cleanSlateFirst("Merge?", true, ["A"])]) assert.equal(ownerWrote(text), false);
});
