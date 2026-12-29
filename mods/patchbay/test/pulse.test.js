import "./stubs/hooks.mjs";
import { test, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost } from "./stubs/ui.mjs";

const { default: Patchbay } = await import("../main.js");
const { pulse, lookOnRedraw, ringMail, ALWAYS, MAIL_LOOK_MS, MAIL_GAP_MS } = await import("../roles/pulse.js");
const { layout, focused, run, inOneTick, TICK_OVER_BY_MS } = await import("../roles/now.js");

const NOW = Date.UTC(2026, 11, 18, 12);
const CMD_TICK = 150, STATUS_TICK = 1000;
const settle = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r)); };
mock.timers.enable({ apis: ["Date"], now: NOW });
after(() => mock.timers.reset());
beforeEach(() => { mock.timers.setTime(NOW); resetHost(); });

function countedReads(name, value) {
  let reads = 0, held = value;
  Object.defineProperty(H, name, { get() { reads++; return held; }, set(next) { held = next; }, configurable: true, enumerable: true });
  return () => reads;
}

function quietConsole(body) {
  const log = console.log, said = [];
  console.log = (line) => said.push(String(line));
  try { body(); } finally { console.log = log; }
  return said;
}

function recordingCx() {
  const every = [];
  const cx = { timer: { every(ms, f) { every.push([ms, f]); return { cancel() {} }; }, after() { return { cancel() {} }; } },
    spawn() {}, bind_keys() {}, focus_handle: () => ({ focus() {} }), notify() {}, sleep: () => new Promise(() => {}) };
  return { cx, every };
}

test("inside one tick the layout and the focus are read from Herdr once, however many handlers ask; outside a tick every ask is a read", () => {
  const layoutReads = countedReads("tree", { id: "root" }), focusReads = countedReads("focused", { tab: "t1" });
  inOneTick(() => { layout(); layout(); focused(); focused(); assert.equal(layout().id, "root"); });
  assert.deepEqual([layoutReads(), focusReads()], [1, 1]);
  layout(); layout();
  assert.equal(layoutReads(), 3);
});

test("a command sent to Herdr inside a tick makes the next ask a fresh read, so a handler never acts on the layout from before its own command", () => {
  const layoutReads = countedReads("tree", { id: "root" });
  inOneTick(() => { layout(); run("layout.select", { stack: "work-view", child: "chat" }); layout(); layout(); });
  assert.equal(layoutReads(), 2);
  assert.deepEqual(H.runs, [["layout.select", { stack: "work-view", child: "chat" }]]);
});

test("a tick inside a tick keeps its own reads and gives the outer one back", () => {
  const layoutReads = countedReads("tree", { id: "root" });
  inOneTick(() => { layout(); inOneTick(() => { layout(); layout(); }); layout(); });
  assert.equal(layoutReads(), 2);
});

test("a script Herdr stopped for its time never closes its tick, so the answers of a tick that old are not given to anyone", () => {
  const layoutReads = countedReads("tree", { id: "root" });
  inOneTick(() => {
    layout(); layout();
    assert.equal(layoutReads(), 1);
    mock.timers.setTime(NOW + TICK_OVER_BY_MS);
    layout(); layout();
    assert.equal(layoutReads(), 3);
    inOneTick(() => { layout(); layout(); });
    layout();
    assert.equal(layoutReads(), 5);
  });
});

test("a pulse runs its handlers in the order given, with the view and the context", () => {
  const ran = [], view = {}, cx = {};
  const beat = pulse("test", ["a", "b", "c"].map((name) => ({ name, step: (v, c) => ran.push([name, v === view, c === cx]) })));
  beat(view, cx);
  assert.deepEqual(ran, [["a", true, true], ["b", true, true], ["c", true, true]]);
});

test("a handler that throws is written to the console by name and the handlers after it still run, as when each had a timer of its own", () => {
  const ran = [];
  const beat = pulse("keys", [
    { name: "first", step: () => ran.push("first") },
    { name: "broken", step: () => { throw new Error("boom"); } },
    { name: "last", step: () => ran.push("last") },
  ]);
  const said = quietConsole(() => beat({}, {}));
  assert.deepEqual(ran, ["first", "last"]);
  assert.match(said[0], /patchbay: keys: broken failed: Error: boom/);
});

test("a handler with a sign runs on the first tick, at once when its sign changes, and otherwise only once in MAIL_LOOK_MS", () => {
  let runs = 0, mark = "tab-1";
  const beat = pulse("keys", [{ name: "view", step: () => { runs++; }, sign: () => mark }]);
  const view = {};
  beat(view, {});
  assert.equal(runs, 1, "first tick");
  mock.timers.tick(CMD_TICK); beat(view, {});
  assert.equal(runs, 1, "nothing changed");
  mark = "tab-2";
  mock.timers.tick(CMD_TICK); beat(view, {});
  assert.equal(runs, 2, "the sign changed: at once");
  mock.timers.tick(MAIL_LOOK_MS - CMD_TICK); beat(view, {});
  assert.equal(runs, 2);
  mock.timers.tick(CMD_TICK); beat(view, {});
  assert.equal(runs, 3, "MAIL_LOOK_MS since its last run");
});

test("a handler whose sign says ALWAYS runs on every tick, and each view keeps its own marks", () => {
  let runs = 0;
  const beat = pulse("keys", [{ name: "side", step: () => { runs++; }, sign: (view) => (view.busy ? ALWAYS : "idle") }]);
  const busy = { busy: true }, idle = { busy: false };
  for (let i = 0; i < 3; i++) { beat(busy, {}); beat(idle, {}); mock.timers.tick(CMD_TICK); }
  assert.equal(runs, 3 + 1);
});

function startedKeys() {
  const { cx, every } = recordingCx();
  const v = Object.create(Patchbay.prototype);
  v.role = "keys";
  const called = [];
  for (const name of ["viewTick", "narrowTick", "sideTick", "visitsTick", "settingsRequestTick", "tasksTick", "ideasActTick", "configTick"]) v[name] = () => called.push(name);
  v.initKeys(cx);
  const tick = () => { called.length = 0; for (const [ms, f] of every) if (ms === MAIL_LOOK_MS) f(cx); return [...called]; };
  return { v, every, tick };
}

test("the keys role has no 150 ms timer left and one slow look at its mailboxes; a look runs the handlers in their old order", () => {
  const { every, tick } = startedKeys();
  assert.deepEqual([every.filter(([ms]) => ms === CMD_TICK).length, every.filter(([ms]) => ms === MAIL_LOOK_MS).length], [0, 1]);
  assert.deepEqual(tick(), ["viewTick", "narrowTick", "settingsRequestTick", "tasksTick", "sideTick", "ideasActTick", "visitsTick", "configTick"]);
});

test("with nothing changed the keys role's tick leaves the view, narrow and side handlers alone and still looks at the requests; a tab switch, a view act, a new width or a side act runs its handler on the next tick", () => {
  H.focused = { tab: "t1", space: "sp1" };
  const { tick } = startedKeys();
  tick();
  mock.timers.tick(CMD_TICK);
  assert.deepEqual(tick(), ["settingsRequestTick", "tasksTick", "ideasActTick", "visitsTick", "configTick"]);
  H.focused = { tab: "t2", space: "sp1" };
  mock.timers.tick(CMD_TICK);
  assert.deepEqual(tick().filter((n) => ["viewTick", "narrowTick", "sideTick"].includes(n)), ["viewTick", "sideTick"]);
  H.shared["patchbay.view.act"] = { id: "s1", view: "chat", at: Date.now() };
  mock.timers.tick(CMD_TICK);
  assert.deepEqual(tick().filter((n) => ["viewTick", "narrowTick", "sideTick"].includes(n)), ["viewTick"]);
  H.shared["patchbay.window.width"] = { width: 900, at: Date.now() };
  mock.timers.tick(CMD_TICK);
  assert.deepEqual(tick().filter((n) => ["viewTick", "narrowTick", "sideTick"].includes(n)), ["narrowTick"]);
  H.shared["patchbay.side.acts"] = { acts: [{ act: "close", tab: "t2", at: Date.now() }] };
  mock.timers.tick(CMD_TICK);
  assert.deepEqual(tick().filter((n) => ["viewTick", "narrowTick", "sideTick"].includes(n)), ["sideTick"]);
});

test("the quiet handlers of the keys role still run once in MAIL_LOOK_MS, so a change no sign shows (a hidden sidebar, a branch that died) is seen within a second", () => {
  H.focused = { tab: "t1", space: "sp1" };
  const { tick } = startedKeys();
  tick();
  const ranQuiet = [];
  for (let gone = CMD_TICK; gone <= MAIL_LOOK_MS; gone += CMD_TICK) { mock.timers.tick(CMD_TICK); ranQuiet.push(...tick().filter((n) => ["viewTick", "narrowTick", "sideTick"].includes(n))); }
  assert.deepEqual(ranQuiet, ["viewTick", "narrowTick", "sideTick"]);
});

test("a view switch not yet kept by the sidebar, or a side branch being started or saved, keeps its handler on every tick", () => {
  H.focused = { tab: "t1", space: "sp1" };
  const { v, tick } = startedKeys();
  tick();
  v.unsaved.set("s1", { view: "chat", addr: "t1", at: NOW, tries: 0 });
  v.sideStarting = new Set(["t1"]);
  mock.timers.tick(CMD_TICK);
  assert.deepEqual(tick().filter((n) => ["viewTick", "sideTick"].includes(n)), ["viewTick", "sideTick"]);
  mock.timers.tick(CMD_TICK);
  assert.deepEqual(tick().filter((n) => ["viewTick", "sideTick"].includes(n)), ["viewTick", "sideTick"]);
});

test("the sidebar role has no 150 ms timer left and one slow look at its mailboxes, and its status tick reads the terminals and the spaces from Herdr once", () => {
  const { cx, every } = recordingCx();
  const v = Object.create(Patchbay.prototype);
  v.role = "sidebar";
  v.initSidebar(cx);
  assert.deepEqual([every.filter(([ms]) => ms === CMD_TICK).length, every.filter(([ms]) => ms === MAIL_LOOK_MS).length], [0, 1]);
  Object.assign(v, { loaded: true, config: null, store: null, flush() {}, publish() { this.snapshot(); this.snapshot(); } });
  const terminalReads = countedReads("terminals", []), spaceReads = countedReads("spaces", []);
  for (const [ms, f] of every) if (ms === STATUS_TICK) f(cx);
  assert.deepEqual([terminalReads(), spaceReads()], [1, 1]);
});

function listening() {
  const looks = [], sleeps = [], view = {};
  const cx = { timer: { every() {} }, spawn(body) { body(cx); },
    sleep(ms) { sleeps.push(ms); return new Promise((wake) => setImmediate(() => { mock.timers.tick(ms); wake(); })); } };
  lookOnRedraw(view, cx, (v) => { v.mailLooked = Date.now(); looks.push(Date.now() - NOW); });
  return { view, looks, sleeps };
}

test("a redraw is the signal that something was posted: the role looks at its mailboxes at once, with no timer in between", async () => {
  const { view, looks } = listening();
  await settle();
  assert.deepEqual(looks, [], "nothing drawn, nothing looked at");
  ringMail(view);
  await settle();
  assert.deepEqual(looks, [0]);
});

test("redraws that come in a burst (a pointer over the sidebar) are one look, and looks are never closer than MAIL_GAP_MS, so a handler that posts on every look cannot spin", async () => {
  const { view, looks, sleeps } = listening();
  ringMail(view); ringMail(view); ringMail(view);
  await settle();
  assert.deepEqual(looks, [0]);
  mock.timers.tick(30);
  ringMail(view);
  await settle();
  assert.deepEqual(looks, [0, MAIL_GAP_MS]);
  assert.deepEqual(sleeps, [0, MAIL_GAP_MS - 30]);
});

test("a redraw during a look is not lost: the role looks once more after it", async () => {
  const looks = [], view = {};
  const cx = { timer: { every() {} }, spawn(body) { body(cx); }, sleep: () => new Promise((wake) => setImmediate(wake)) };
  lookOnRedraw(view, cx, (v) => { looks.push(looks.length); if (looks.length === 1) ringMail(v); });
  ringMail(view);
  await settle();
  await settle();
  assert.deepEqual(looks, [0, 1]);
});

test("drawing the keys copy or the sidebar rings its mail", () => {
  for (const [role, draw] of [["keys", "renderKeys"], ["sidebar", "renderSidebar"]]) {
    const v = Object.assign(Object.create(Patchbay.prototype), { role, loaded: false, config: null });
    v[draw]();
    assert.equal(v.mailRung, true, role);
  }
});
