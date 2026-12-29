import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state, reset, fakeCx, settle, nodeOf } from "./stubs/ui.mjs";

const { default: Code } = await import("../main.js");
const { pageBody } = await import("../ui/page.js");
const { uiOf } = await import("../lib.js");
const PAGE = "/r/out/index.html";
const VIEW = { state: "ok", w: 1280, cut: false, net: false, still: false, parts: [{ name: "v-0.png", h: 800 }] };
const shots = () => state.execs.filter(([cmd]) => cmd === "python3");
const asked = () => JSON.parse(shots().at(-1)[1][3]);
const drawn = (tab) => JSON.stringify(nodeOf(pageBody(tab, uiOf(null))));

beforeEach(() => {
  reset();
  state.record = true;
  state.spaces = [{ id: "sp1", active: true }];
  state.props = { path: PAGE, root: "/r", on: null, line: null, token: "1-new", at: Date.now() };
  state.files[PAGE] = "<h1>one</h1>";
  state.watchFolder = () => Object.assign(new Promise(() => {}), { cancel() {} });
  state.exec = async (cmd) => ({ code: 0, stdout: { python3: JSON.stringify(VIEW), "/usr/bin/osascript": "ok\n" }[cmd] ?? "" });
});

async function until(ready) {
  for (let i = 0; i < 200 && !ready(); i++) await new Promise((r) => setTimeout(r, 5));
  assert.ok(ready(), "waited in vain");
}

async function mount() {
  const tab = Object.create(Code.prototype), cx = fakeCx();
  tab.init({}, cx);
  await until(() => tab.code && !tab.shown?.busy());
  return { tab, cx };
}

test("a page opens as its whole picture, taken once, and the browser opens only on a press", async () => {
  const { tab, cx } = await mount();
  assert.equal(tab.view, "preview");
  assert.equal(shots().length, 1);
  assert.deepEqual([asked().page, asked().dark, asked().fresh], [PAGE, true, false]);
  assert.match(drawn(tab), /data\/patchbay\/chat-pictures\/v-0\.png/);
  tab.setView("source", cx); tab.setView("preview", cx);
  await settle();
  assert.equal(shots().length, 1);
  assert.equal(state.execs.some(([cmd]) => cmd === "/usr/bin/osascript"), false);
  tab.openInBrowser(cx);
  await settle();
  assert.deepEqual([state.execs.at(-1)[0], state.execs.at(-1)[1].at(-1)], ["/usr/bin/osascript", PAGE]);
  tab.close();
});

test("a changed page, another theme and Refresh each draw it again; only Refresh passes the kept picture by", async () => {
  const { tab, cx } = await mount();
  state.files[PAGE] = "<h1>two</h1>";
  const { loadTab } = await import("../load.js");
  await loadTab(tab, cx);
  assert.deepEqual([shots().length, asked().fresh], [2, false]);
  state.shared["patchbay.ui"] = { dark: false };
  cx.timerFns.forEach((fn) => fn(cx));
  assert.deepEqual([shots().length, asked().dark], [3, false]);
  tab.refreshPage(cx);
  assert.deepEqual([shots().length, asked().fresh], [4, true]);
  tab.close();
});

test("the keys move the page in Preview and leave the code of Source alone", async () => {
  const { tab, cx } = await mount();
  drawn(tab);
  const moved = () => state.runs.filter(([name]) => name === "scroll").map(([, to]) => to);
  tab.keyDown({ keystroke: "end" }, cx);
  assert.deepEqual(moved(), [9]);
  tab.setView("source", cx);
  tab.keyDown({ keystroke: "end" }, cx);
  assert.deepEqual(moved(), [9]);
  tab.close();
});

test("a page asks for the keyboard until it has it, then leaves it alone until the tab is left", async () => {
  const { tab, cx } = await mount(), { pageFocus } = tab;
  Object.assign(tab, { key: "p1", token: "1-new" });
  const at = (pane) => { state.focused = { pane }; tab.render(cx); };
  const tick = () => { cx.timerFns.forEach((fn) => fn(cx)); return pageFocus.focused; };
  assert.equal(tick(), 0, "the tab is not in front");
  at("p1");
  pageFocus.deaf = 2;
  assert.deepEqual([tick(), tick(), tick(), tick()], [1, 2, 3, 3]);
  pageFocus.has = false;
  assert.equal(tick(), 3, "the person moved the keyboard on");
  at("p2"); tick(); at("p1");
  assert.equal(tick(), 4);
  tab.close();
});

test("a page opened at a line starts as its code and is pictured only when Preview is chosen", async () => {
  state.props.line = 1;
  const { tab, cx } = await mount();
  assert.equal(tab.view, "source");
  assert.equal(shots().length, 0);
  tab.setView("preview", cx);
  await until(() => tab.shown?.state === "ok");
  assert.equal(shots().length, 1);
  tab.close();
});

test("a picture of a page Herdr cut short is taken once more after a time, then the tab says it has none", async (t) => {
  state.exec = (cmd) => (cmd === "python3" ? new Promise(() => {}) : Promise.resolve({ code: 0, stdout: "" }));
  const tab = Object.create(Code.prototype), cx = fakeCx();
  tab.init({}, cx);
  await until(() => shots().length === 1);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const tick = () => cx.timerFns.forEach((fn) => fn(cx));
  tick();
  assert.equal(shots().length, 1);
  for (const [count, said] of [[2, "drawing"], [2, "bad"], [2, "bad"]]) {
    t.mock.timers.tick(45001);
    tick();
    assert.deepEqual([shots().length, tab.shown.state], [count, said]);
  }
  tab.close();
});

test("a page that could not be pictured says so, and one on another machine stays code", async () => {
  state.exec = async () => ({ code: 0, stdout: JSON.stringify({ state: "blank" }) });
  const { tab } = await mount();
  assert.equal(tab.shown.state, "blank");
  assert.match(drawn(tab), /pb-page-note/);
  tab.close();
  state.props = { ...state.props, on: "vps" };
  const far = (await mount().catch(() => null))?.tab;
  assert.equal(far.view, null);
  far.close();
});
