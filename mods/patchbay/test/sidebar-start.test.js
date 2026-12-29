import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost } from "./stubs/ui.mjs";

const { default: Patchbay } = await import("../main.js");
const { askProgramsAgain } = await import("../io.js");

const CLAUDE = [{ key: "claude", run: ["claude"], installed: true }];
const NEVER = new Promise(() => {});
const TURNS = 40;
const LONGEST_READ_MS = 5000;

async function loadedView(view) {
  const end = Date.now() + LONGEST_READ_MS;
  while (!view.loaded && Date.now() < end) await settle();
  return view.loaded;
}

const settle = async () => { for (let turn = 0; turn < TURNS; turn++) await new Promise((done) => setImmediate(done)); };

beforeEach(() => {
  resetHost();
  askProgramsAgain();
  H.programs = CLAUDE;
});

function started(over = {}) {
  const view = Object.create(Patchbay.prototype);
  const after = [], drawn = { times: 0 };
  Object.assign(view, { role: "sidebar", tick() {}, readDue() {}, ...over });
  const cx = {
    spawn(body) { Promise.resolve(body(cx)).catch(() => {}); }, notify() { drawn.times += 1; }, sleep: () => NEVER,
    timer: { every() {}, after(ms, run) { after.push({ ms, run }); } },
  };
  view.initSidebar(cx);
  const late = () => after.splice(0).filter(({ run }) => { run(cx); return true; }).map(({ ms }) => ms);
  return { view, late, drawn };
}

test("a view that closed while it asked Herdr for the agents leaves no one waiting: an install makes the views twice in one build, and the second sidebar asks for itself", async () => {
  H.programs = NEVER;
  const closed = started();
  await settle();
  assert.equal(closed.view.loaded, false);
  H.programs = CLAUDE;
  const { view } = started();
  assert.equal(await loadedView(view), true);
  assert.deepEqual([...view.knownKeys], ["claude"]);
});

test("the agents are asked of Herdr in the asker's own turn, as Herdr drops the answer to a call made from a bare promise callback", () => {
  const before = H.agentsAsked.length;
  const { view } = started();
  view.loadKnown();
  assert.ok(H.agentsAsked.length > before);
});

test("a start that hangs is written down with the step it hangs on and made again; the second start does not wait for the agents", async () => {
  H.programs = NEVER;
  const { view, late, drawn } = started();
  await settle();
  assert.equal(view.loaded, false);
  assert.equal(late().length, 1);
  assert.equal(await loadedView(view), true);
  assert.ok(view.config && view.store);
  assert.ok(drawn.times > 0);
  assert.deepEqual(view.loopErrors.map(({ where, message }) => [where, /agents/.test(message)]), [["start", true]]);
  late();
  assert.deepEqual(late(), [], "a loaded sidebar sets no more checks");
});

test("a start that throws is written down and made again, each time after a longer wait, up to a minute", async () => {
  const { view, late } = started({ keepStart() { throw new Error("bad store"); } });
  const waits = [];
  const fails = () => (view.loopErrors ?? []).filter(({ message }) => message === "bad store").length;
  for (let start = 1; start <= 6; start++) {
    const end = Date.now() + LONGEST_READ_MS;
    while (fails() < start && Date.now() < end) await settle();
    waits.push(...late());
  }
  assert.deepEqual(waits, [5000, 10000, 20000, 40000, 60000, 60000]);
  assert.equal(view.loopErrors.length, 6);
  delete view.keepStart;
  assert.equal(await loadedView(view), true);
});

test("until Herdr has named the agents, a sidebar started without them throws away no record of a session it may not recognise", async () => {
  let answer;
  H.programs = new Promise((resolve) => { answer = resolve; });
  const { view, late } = started();
  await settle();
  late();
  assert.equal(await loadedView(view), true);
  const id = "t-t6m-16397";
  view.store = { ...view.store, records: { [id]: { name: "Mine" } } };
  view.flush = () => {};
  view.dropBare([]);
  assert.ok(view.store.records[id]);
  answer(CLAUDE);
  await settle();
  view.dropBare([]);
  assert.equal(view.store.records[id], undefined);
});

test("an answer that comes late to a start given up changes nothing in the sidebar already loaded", async () => {
  let answer;
  H.programs = new Promise((resolve) => { answer = resolve; });
  const { view, late } = started();
  await settle();
  late();
  assert.equal(await loadedView(view), true);
  const { store } = view;
  answer(CLAUDE);
  await settle();
  assert.equal(view.store, store);
  assert.deepEqual([...view.knownKeys], ["claude"]);
});
