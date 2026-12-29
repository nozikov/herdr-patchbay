import "./stubs/hooks.mjs";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { state } from "./stubs/ui.mjs";
import { chat } from "./rows-snapshot.mjs";

const { bigPaste } = await import("../chat/composer.js");
state.capture = true;
after(() => { state.capture = false; });
state.agents = [{ address: "t1", status: "idle", tab: "tab1", app: "claude" }];

const CMDS = [{ name: "clear", about: "Clear" }, { name: "compact", about: "Compact" }];
const fakeTextareaState = (v = "") => ({ v, value() { return this.v; }, set_value(x) { this.v = x; }, set_rows() {}, focus() {} });
const fakeCx = () => { const cx = { stops: 0, notifies: 0, stop_propagation() { cx.stops++; }, notify() { cx.notifies++; }, timer: { after() {}, every() {} } }; return cx; };

function shownChatRecordingEnterPickAndSend(over = {}) {
  const c = chat({ addr: "t1", machine: null, phase: "ready", kind: "claude", t: { foreground: { argv: ["claude"] } }, dflts: {}, rs: null,
    box: fakeTextareaState(), files: [], subOpen: new Set(), subAct: new Map(), sentAt: new Map(), goneAt: new Map(), slashSel: 0, slashOff: null,
    cmds: [], note: null, focused: true, hint: null, lineH: 21, textH: 21, boxKey: "1|false", pinned: true, stick: true, ...over });
  c.status = () => "idle";
  c.calls = { enter: 0, sendBox: 0, pick: [] };
  c.enter = () => { c.calls.enter++; };
  c.sendBox = () => { c.calls.sendBox++; };
  c.pick = (x) => { c.calls.pick.push(x); };
  return c;
}
function footerKeyAndSlashActions(c) {
  state.handlers = [];
  c.footer(c.tk);
  const key = state.handlers.find((h) => h[0] === "on_key_down")[1];
  const action = Object.fromEntries(state.handlers.filter((h) => h[0] === "on_action").map((h) => [h[1], h[2]]));
  return { key, action };
}
const press = (fn, k, modifiers = {}) => { const cx = fakeCx(); fn({ key: k, modifiers }, cx); return cx; };

test("composer keys: Enter sends once and stops before the textarea makes it a new line; Shift+Enter is left to the textarea", () => {
  const c = shownChatRecordingEnterPickAndSend();
  const { key } = footerKeyAndSlashActions(c);
  assert.equal(press(key, "enter").stops, 1);
  assert.equal(c.calls.enter, 1);
  const cx = press(key, "enter", { shift: true });
  assert.equal(c.calls.enter, 1);
  assert.equal(cx.stops, 0);
});

test("composer keys: ⌘Enter sends the box now and stops; plain Enter is not that", () => {
  const c = shownChatRecordingEnterPickAndSend();
  c.sendBoxNow = () => { c.calls.now = (c.calls.now ?? 0) + 1; };
  const { key } = footerKeyAndSlashActions(c);
  assert.equal(press(key, "enter", { platform: true }).stops, 1);
  assert.equal(c.calls.now, 1);
  assert.equal(c.calls.enter, 0);
  press(key, "enter");
  assert.equal(c.calls.now, 1);
});

test("composer keys: ⌘Enter with the \"/\" list open is plain Enter", () => {
  const c = shownChatRecordingEnterPickAndSend({ cmds: CMDS, box: fakeTextareaState("/co") });
  c.sendBoxNow = () => { c.calls.now = (c.calls.now ?? 0) + 1; };
  const { key } = footerKeyAndSlashActions(c);
  press(key, "enter", { platform: true });
  assert.equal(c.calls.enter, 1);
  assert.equal(c.calls.now ?? 0, 0);
});

test("composer keys: Escape stays in the composer, never on to the terminal or anything around it", () => {
  const c = shownChatRecordingEnterPickAndSend();
  const { key } = footerKeyAndSlashActions(c);
  assert.equal(press(key, "escape").stops, 1);
  assert.equal(c.calls.enter, 0);
});

test("composer keys: Escape is Stop while the agent can be stopped, and still goes no further", () => {
  const c = shownChatRecordingEnterPickAndSend();
  let stops = 0;
  c.canStop = () => true;
  c.stop = () => { stops++; };
  const { key } = footerKeyAndSlashActions(c);
  assert.equal(press(key, "escape").stops, 1);
  assert.equal(stops, 1);
  c.canStop = () => false;
  assert.equal(press(key, "escape").stops, 1);
  assert.equal(stops, 1);
  const open = shownChatRecordingEnterPickAndSend({ box: fakeTextareaState("/c"), cmds: CMDS });
  open.canStop = () => true;
  open.stop = () => { stops++; };
  assert.equal(press(footerKeyAndSlashActions(open).key, "escape").stops, 1);
  assert.equal(stops, 1);
});

test("composer keys with the \"/\" list: Down, Up wrap; Tab takes; Escape closes it until the words change", () => {
  const c = shownChatRecordingEnterPickAndSend({ box: fakeTextareaState("/c"), cmds: CMDS });
  let h = footerKeyAndSlashActions(c);
  const list = c.suggestions();
  assert.equal(list.length, 2);
  assert.equal(press(h.key, "down").stops, 1);
  assert.equal(c.slashSel, 1);
  c.slashSel = 0; h = footerKeyAndSlashActions(c);
  assert.equal(press(h.key, "up").stops, 1);
  assert.equal(c.slashSel, list.length - 1);
  c.slashSel = 1; h = footerKeyAndSlashActions(c);
  assert.equal(press(h.key, "tab").stops, 1);
  assert.deepEqual(c.calls.pick, [list[1]]);
  assert.equal(press(h.key, "escape").stops, 1);
  assert.equal(c.slashOff, "/c");
  assert.equal(c.suggestions().length, 0);
  c.box.v = "/co";
  assert.equal(c.suggestions().length, 1);
  c.box.v = "/c";
  const viaKeyBindingAction = (name) => { const cx = fakeCx(); h.action[name]({}, cx); return cx; };
  c.slashOff = null; c.slashSel = 0; h = footerKeyAndSlashActions(c);
  assert.equal(viaKeyBindingAction("pb_chat_slash_down").stops, 1);
  assert.equal(c.slashSel, 1);
  c.slashSel = 0; h = footerKeyAndSlashActions(c);
  assert.equal(viaKeyBindingAction("pb_chat_slash_up").stops, 1);
  assert.equal(c.slashSel, list.length - 1);
  c.calls.pick.length = 0; c.slashSel = 1; h = footerKeyAndSlashActions(c);
  assert.equal(viaKeyBindingAction("pb_chat_slash_take").stops, 1);
  assert.deepEqual(c.calls.pick, [list[1]]);
  c.slashOff = null; h = footerKeyAndSlashActions(c);
  assert.equal(viaKeyBindingAction("pb_chat_slash_close").stops, 1);
  assert.equal(c.slashOff, "/c");
});

test("composer keys: Tab on the agent's suggestion puts it in the box", () => {
  const c = shownChatRecordingEnterPickAndSend({ hint: "next" });
  const { key } = footerKeyAndSlashActions(c);
  press(key, "tab");
  assert.equal(c.box.value(), "next");
  assert.equal(c.hint, null);
  assert.equal(c.lastValue, "next");
});

function composerInitHandlersOverFakeBox(c) {
  const spawned = [];
  const cx = { timer: { every() {}, after() {} }, spawn: (f) => spawned.push(f), bind_keys() {}, notify() {} };
  state.handlers = [];
  c.composerInit(cx);
  const on = (name) => state.handlers.find((h) => h[0] === "on" && h[1] === name)[2];
  const change = on("change"), submit = on("submit");
  const boxed = spawned.length;
  c.box = fakeTextareaState();
  return { change: () => change({}, cx), submit: (e) => submit(e, cx), spawned: () => spawned.length - boxed };
}
const typed = (c, was, now) => { c.box.v = now; c.lastValue = was; };

test("composer submit: the textarea's own submit sends once; with Shift it sends nothing", () => {
  const c = shownChatRecordingEnterPickAndSend();
  const run = composerInitHandlersOverFakeBox(c);
  run.submit({ shift: true });
  assert.equal(c.calls.enter, 0);
  run.submit({});
  assert.equal(c.calls.enter, 1);
});

test("composer change: a paste over 8192 characters becomes a file, the box keeps the rest", () => {
  const c = shownChatRecordingEnterPickAndSend();
  const run = composerInitHandlersOverFakeBox(c);
  typed(c, "abcd", `ab${"x".repeat(9000)}cd`);
  run.change();
  assert.equal(c.box.value(), "abcd");
  assert.equal(c.lastValue, "abcd");
  assert.equal(run.spawned(), 1);
});

test("composer change: a paste of more than 200 new lines becomes a file", () => {
  const c = shownChatRecordingEnterPickAndSend();
  const run = composerInitHandlersOverFakeBox(c);
  typed(c, "ab", `a${"\nx".repeat(201)}b`);
  run.change();
  assert.equal(c.box.value(), "ab");
  assert.equal(run.spawned(), 1);
});

test("composer change: file:// lines become attachments, the other words stay", () => {
  const c = shownChatRecordingEnterPickAndSend();
  const run = composerInitHandlersOverFakeBox(c);
  typed(c, "", "file:///tmp/a.png\nhello");
  run.change();
  assert.deepEqual(c.files.map((f) => f.path), ["/tmp/a.png"]);
  assert.equal(c.box.value(), "hello");
});

test("bigPaste: the pasted middle and what the box keeps; small changes are none", () => {
  assert.deepEqual(bigPaste("abcd", `ab${"x".repeat(9000)}cd`), { pasted: "x".repeat(9000), rest: "abcd" });
  assert.equal(bigPaste("a", "ab"), null);
  assert.notEqual(bigPaste("", "l\n".repeat(201)), null);
});

const timed = () => { const later = []; const cx = { ...fakeCx(), timer: { after: (_ms, f) => later.push(f), every() {} } }; return { cx, run: () => later.splice(0).forEach((f) => f(cx)) }; };
const real = (c) => { delete c.enter; delete c.sendBox; c.placeSeen = () => {}; c.draftKey = null; return c; };

test("enter with nothing typed: the agent's own suggestion goes, as Enter would send it in its terminal", () => {
  const c = real(shownChatRecordingEnterPickAndSend({ hint: "run the tests" }));
  const sent = [];
  c.send = (m) => { sent.push(m.text); return "now"; };
  c.enter(fakeCx());
  assert.deepEqual(sent, ["run the tests"]);
  assert.equal(c.hint, null);
});

test("sendBox: Enter's new line, if the textarea adds it after the send, is taken out again; words held in the box lose it too", () => {
  const c = real(shownChatRecordingEnterPickAndSend({ box: fakeTextareaState("hi") }));
  c.send = () => "now";
  const sent = timed();
  c.sendBox(sent.cx);
  c.box.v = "\n";
  sent.run();
  assert.equal(c.box.value(), "");
  const h = real(shownChatRecordingEnterPickAndSend({ box: fakeTextareaState("hi") }));
  h.send = () => "hold";
  const held = timed();
  h.sendBox(held.cx);
  h.box.v = "hi\n";
  held.run();
  assert.equal(h.box.value(), "hi");
});

test("sizeBox: one spare row under the words while they fit 8 rows, so they never overflow; past 8 rows it shows 8 and scrolls", () => {
  const rows = [];
  const c = shownChatRecordingEnterPickAndSend({ box: { ...fakeTextareaState(), set_rows: (n) => rows.push(n) }, boxKey: null, pinned: false });
  c.sizeBox();
  c.textH = 21 * 3; c.sizeBox();
  c.textH = 21 * 8; c.sizeBox();
  c.textH = 21 * 12; c.sizeBox();
  assert.deepEqual(rows, [2, 4, 9, 8]);
  assert.equal(c.boxSpare, false);
});

test("suggestions: Enter's new line may already be in the box when the submit comes; the \"/\" list still matches", () => {
  const c = shownChatRecordingEnterPickAndSend({ cmds: CMDS, box: fakeTextareaState("/cle\n") });
  assert.deepEqual(c.suggestions().map((x) => x.name), ["clear"]);
});

const { restarting } = await import("../chat/shared.js");
const pressable = (c, id) => {
  const calls = [];
  state.calls = calls;
  try { c.footer(c.tk); } finally { state.calls = null; }
  const at = calls.findIndex((k) => k[0] === "id" && k[1] === id);
  if (at < 0) return null;
  const next = calls.findIndex((k, i) => i > at && k[0] === "id");
  return calls.slice(at, next < 0 ? undefined : next).some((k) => k[0] === "on_click");
};

test("mid-restart nothing goes and nothing is attached: Attach and Send take no press, the model button shows what runs but opens nothing", () => {
  const c = shownChatRecordingEnterPickAndSend({ box: fakeTextareaState("hi") });
  c.running = () => ({ menu: null, row: null, c: {} });
  c.pickWords = () => "Model";
  assert.deepEqual(["pb-chat-attach", "pb-chat-send", "pb-chat-model"].map((id) => pressable(c, id)), [true, true, true]);
  restarting.add("t1");
  try {
    assert.deepEqual(["pb-chat-attach", "pb-chat-send", "pb-chat-model"].map((id) => pressable(c, id)), [false, false, false]);
  } finally { restarting.delete("t1"); }
});

test("the side copy has no model button: a branch's restart would resume it without --fork-session", () => {
  const c = shownChatRecordingEnterPickAndSend({ box: fakeTextareaState("hi") });
  c.running = () => ({ menu: null, row: null, c: {} });
  c.pickWords = () => "Model";
  c.side = true;
  assert.equal(pressable(c, "pb-chat-model"), null);
  assert.equal(pressable(c, "pb-chat-send"), true);
});

test("the paperclip asks the system picker for several files: chosen ones attach, a cancel says nothing, a broken picker says so", async () => {
  const c = shownChatRecordingEnterPickAndSend();
  const said = [];
  c.say = (text, bad) => { said.push([text, bad]); };
  const asked = [];
  const run = async (answer) => {
    state.pickFiles = (o) => { asked.push(o); return answer(); };
    let picked = null;
    const cx = { ...fakeCx(), spawn: (f) => { picked = f(cx); } };
    c.pickFiles(cx);
    await picked;
    assert.equal(c.picking, false);
  };
  await run(() => ["/x/a.png", "/x/b.txt"]);
  assert.deepEqual(c.files.map((f) => f.path), ["/x/a.png", "/x/b.txt"]);
  assert.deepEqual(asked[0], { prompt: c.tk.text.pickTitle, multiple: true });
  await run(() => null);
  assert.equal(c.files.length, 2);
  assert.deepEqual(said, []);
  await run(() => { throw new Error("no picker"); });
  assert.deepEqual(said, [[c.tk.text.pickFailed, true]]);
  state.pickFiles = null;
});
