import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, resetHost, tree } from "./stubs/ui.mjs";

const { default: Picture } = await import("../main.js");
const COLOR = { fg: "a", fg2: "b", fg3: "c", raise: "d", panel: "e", canvas: "f" };
const WORDS = { "page.browser": "Browser", "page.refresh": "Refresh", "page.drawing": "Drawing", "page.gone": "no longer there", "page.empty": "is empty", "page.big": "too large",
  "page.blank": "Nothing is drawn", "page.failed": "could not be drawn", "page.net": "from the network", "page.still": "did not finish", "page.cut": "its beginning" };
const VIEW = { state: "ok", w: 1280, cut: false, net: false, still: false, parts: [{ name: "v-0.png", h: 800 }, { name: "v-1.png", h: 100 }] };
const says = (view) => async () => ({ code: 0, stdout: JSON.stringify(view) });
const turns = () => new Promise((r) => setImmediate(r));

async function opened(exec) {
  resetHost({ exec, props: { page: "/r/a.html", name: "a.html", w: 1304, dark: false, text: WORDS, color: COLOR, size: { r: 8, rBox: 10, icon: 16 }, overlay: "ov7" } });
  const v = Object.create(Picture.prototype), ticks = [];
  const cx = { focus_handle: () => ({ focus() {} }), notify() { cx.notified = true; }, stop_propagation() { cx.stopped = true; }, spawn: (fn) => fn(cx),
    timer: { after: (_ms, fn) => fn(), every: (_ms, fn) => ticks.push(fn) } };
  v.init(null, cx);
  await turns();
  return { v, cx, tick: () => ticks.forEach((fn) => fn(cx)) };
}
const drawn = (v) => JSON.stringify(tree(v.render()));
const asked = (n = -1) => JSON.parse(state.execs.at(n)[1][3]);

test("a page is drawn from its parts: only the strips in view, each a window onto the whole part", async () => {
  const { v } = await opened(says(VIEW));
  const list = drawn(v);
  assert.match(list, /"list","a":\["pb-page-parts",12,\[80,80,80,80,80,80,80,80,80,80,80,20\]/);
  assert.equal(list.split('"image"').length - 1, 3);
  assert.match(list, /\["h",80\][^]*?data\/patchbay\/chat-pictures\/v-0\.png"\],"c":\[\["absolute"\],\["top",-80\],\["left",0\],\["w",1280\],\["h",800\]/);
  assert.deepEqual([asked().page, asked().dark, asked().fresh], ["/r/a.html", false, false]);
});

test("the keys move by a strip and by a screen less a strip and stop at both ends, though Herdr leaves a row in view where it is", async () => {
  const { v, cx } = await opened(says({ ...VIEW, parts: [...VIEW.parts, { name: "v-2.png", h: 800 }] }));
  drawn(v);
  const after = (k) => { cx.notified = false; v.keyDown({ keystroke: k }, cx); assert.equal(cx.notified, true); drawn(v); return state.offset; };
  assert.deepEqual(["down", "down", "up", "pagedown", "pageup", "space", "end", "down", "up", "home", "up"].map(after), [80, 160, 80, 420, 80, 420, 1220, 1220, 1140, 0, 0]);
  state.offset = 33;
  assert.deepEqual([after("down"), after("up")], [80, 0]);
  cx.stopped = false;
  v.keyDown({ keystroke: "escape" }, cx);
  assert.equal(cx.stopped, false);
});

test("Refresh draws the page anew, and while it draws the old picture stays and the button is away", async () => {
  const { v, cx } = await opened(says(VIEW));
  assert.match(drawn(v), /pb-page-refresh/);
  state.exec = () => new Promise(() => {});
  v.draw(true, cx);
  assert.equal(asked().fresh, true);
  assert.doesNotMatch(drawn(v), /pb-page-refresh/);
  assert.match(drawn(v), /v-0\.png/);
});

test("a page that is gone, empty, too large or not drawn is one quiet line, and the browser stays at hand", async () => {
  for (const [said, words] of [["gone", "no longer there"], ["empty", "is empty"], ["big", "too large"], ["blank", "Nothing is drawn"], ["bad", "could not be drawn"]]) {
    const { v } = await opened(says({ state: said }));
    assert.match(drawn(v), new RegExp(words));
    assert.match(drawn(v), /pb-page-open/);
  }
  const { v } = await opened(async () => { throw new Error("no python"); });
  assert.match(drawn(v), /could not be drawn/);
});

test("what is missing from the picture is said above it", async () => {
  const { v } = await opened(says({ ...VIEW, net: true, still: true, cut: true }));
  assert.match(drawn(v), /from the network did not finish its beginning/);
  assert.doesNotMatch(drawn((await opened(says(VIEW))).v), /pb-page-notes/);
});

test("a run Herdr cut short frees its place by the clock: once more, then the quiet line; a late answer changes nothing", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1000 });
  const late = [];
  const { v, tick } = await opened(() => new Promise((r) => late.push(r)));
  tick();
  assert.equal(state.execs.length, 1);
  t.mock.timers.tick(45001);
  tick();
  assert.equal(state.execs.length, 2);
  t.mock.timers.tick(45001);
  tick();
  assert.match(drawn(v), /could not be drawn/);
  late.forEach((r) => r({ code: 0, stdout: JSON.stringify(VIEW) }));
  await turns();
  assert.match(drawn(v), /could not be drawn/);
  assert.equal(state.execs.length, 2);
});

test("a closed window takes no late answer and gives its scroll place back", async () => {
  let answer;
  const { v } = await opened(() => new Promise((r) => { answer = r; }));
  v.close();
  answer({ code: 0, stdout: JSON.stringify(VIEW) });
  await turns();
  assert.equal(v.page.view, null);
  assert.equal(state.released, true);
});
