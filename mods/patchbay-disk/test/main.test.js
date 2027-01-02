import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, resetHost, tree } from "./stubs/ui.mjs";
import { diskModel, ALL } from "../lib/model.js";
import { FALLBACK, uiOf } from "../lib.js";

const { blockPx } = await import("../ui/button.js");
const { default: DiskSpace } = await import("../main.js");
const { diskView, diskHeight } = await import("../ui/disk.js");

const GB = 1024 * 1024;
const CALM_PX = blockPx(null, "en"), LOW_PX = blockPx({ totalKb: 460 * GB, freeKb: 18 * GB }, "en");
const LOW_KEY = "patchbay.disk.low", CLOSED_KEY = "patchbay.disk.closed";
const df = (gb) => ({ code: 0, stderr: "", stdout: `head\n/dev/disk1 ${460 * GB} 1 ${gb * GB} 50% /\n` });
const LAYOUT = (px) => ({ root: { children: [{ id: "ports", size: { px: 50 } }, { id: "disk", size: { px } }] } });

function cxFake() {
  const cx = { jobs: [], timers: [], notify() {}, stop_propagation() {}, sleep: async () => {},
    spawn: (body) => { cx.jobs.push(body(cx)); }, timer: { every: (ms, body) => cx.timers.push([ms, body]), after: (_ms, body) => { body(cx); } } };
  return cx;
}
const made = (cx) => { const view = new DiskSpace(); view.init({}, cx); return view; };
const texts = (t) => allTexts(t).filter((text) => !text.endsWith(".svg"));
const allTexts = (t) => {
  if (Array.isArray(t)) return t.flatMap(allTexts);
  if (typeof t === "string") return [t];
  return t?.c ? [...t.a.flatMap(allTexts), ...t.c.filter(([m]) => m === "child" || m === "children").flatMap(([, ...args]) => args.flatMap(allTexts))] : [];
};
const idsIn = (t) => {
  if (Array.isArray(t)) return t.flatMap(idsIn);
  return t?.c ? t.c.flatMap(([m, ...args]) => (m === "id" ? args : args.flatMap(idsIn))) : [];
};
const start = async (free, over = {}) => {
  resetHost({ window: over.window === undefined ? { active: true } : over.window, checking: over.checking ?? false, home: "/Users/a", layout: LAYOUT(over.px ?? CALM_PX), notices: [], reply: (command) => (command === "df" ? df(free.gb) : { code: 1, stdout: "", stderr: "" }), shared: over.shared ?? {} });
  const cx = cxFake(), view = made(cx);
  await Promise.all(cx.jobs);
  return { cx, view };
};

test("the button is an icon alone while there is room and does not write or say anything", async () => {
  const { view } = await start({ gb: 103 });
  assert.deepEqual(texts(tree(view.render(cxFake()))), []);
  assert.deepEqual([state.notices, state.runs, state.shared], [[], [], {}]);
});

test("under 30 GB the button shows the number, its block widens and one warning comes, which opens the window", async () => {
  const free = { gb: 18 }, { cx, view } = await start(free);
  assert.deepEqual(texts(tree(view.render(cxFake()))), ["18 GB free"]);
  assert.deepEqual(state.runs, [["layout.resize", { id: "disk", px: LOW_PX }]]);
  assert.deepEqual(state.notices.map((n) => [n.title, n.level, n.action]), [["18 GB left on the disk", "warning", { name: "mod.open", args: { name: "patchbay-disk" } }]]);
  cx.timers[0][1](cx);
  await Promise.all(cx.jobs);
  assert.equal(state.notices.length, 1);
  assert.equal(state.shared[LOW_KEY], true);
});

test("a start of Herdr with the disk still low says nothing again, and room found again is remembered for the next fall", async () => {
  await start({ gb: 18 }, { shared: { [LOW_KEY]: true }, px: LOW_PX });
  assert.deepEqual([state.notices, state.runs], [[], []]);
  await start({ gb: 80 }, { shared: { [LOW_KEY]: true }, px: LOW_PX });
  assert.equal(state.shared[LOW_KEY], false);
  assert.deepEqual(state.runs, [["layout.resize", { id: "disk", px: CALM_PX }]]);
});

test("without the window only free space is asked, and only while Herdr is in front", async () => {
  const { cx } = await start({ gb: 103 });
  assert.deepEqual(state.execs, [["df", ["-k", "/Users/a/.herdr"]]]);
  assert.deepEqual(cx.timers.map(([ms]) => ms), [600000]);
  state.window = { active: false };
  cx.timers[0][1](cx);
  assert.equal(state.execs.length, 1);
});

test("on a machine where Herdr has made no folder yet, free space is asked of the home folder", async () => {
  resetHost({ window: { active: true }, home: "/Users/a", layout: LAYOUT(CALM_PX), notices: [], reply: (command, args) => (args.at(-1) === "/Users/a" ? df(18) : { code: 1, stdout: "", stderr: "No such file or directory" }) });
  const cx = cxFake();
  made(cx);
  await Promise.all(cx.jobs);
  assert.deepEqual(state.execs.map(([, args]) => args.at(-1)), ["/Users/a/.herdr", "/Users/a"]);
  assert.equal(state.shared[LOW_KEY], true);
});

test("the press that closed the window does not open it again", async () => {
  const { view } = await start({ gb: 103 });
  state.shared[CLOSED_KEY] = Date.now();
  view.press(cxFake());
  assert.equal(state.overlays.length, 0);
});

test("the window stands over the status row at the work area's edge even when the pointer never was over the button", async () => {
  const { view } = await start({ gb: 103 });
  globalThis.window = { viewport_size: () => ({ width: 1280, height: 800 }) };
  try { view.open(Object.assign(cxFake(), { spawn() {} })); } finally { delete globalThis.window; }
  const [{ at, width, height }] = state.overlays;
  assert.deepEqual([at.x + width, at.y + height], [1280 - 48, 800 - 28 - 6]);
});

test("a second warning opens the window too: each ring is a new shared value, since Herdr redraws nothing for an old one", async () => {
  const { view } = await start({ gb: 103 });
  view.open = () => {};
  const rung = [];
  for (const at of [1, 2]) {
    state.props = { overlay: `o${at}` };
    const cx = cxFake(), { now } = Date;
    Date.now = () => now() + at;
    try { made(cx); } finally { Date.now = now; }
    rung.push(state.shared[CLOSED_KEY]);
  }
  assert.notEqual(rung[0], rung[1]);
  state.props = {};
  view.open = () => { view.opened = true; };
  view.press(cxFake());
  assert.equal(view.opened, true);
});

test("Herdr started behind other windows still looks at the disk, but a check of the mod's files does not", async () => {
  await start({ gb: 18 }, { window: null });
  assert.equal(state.notices.length, 1);
  await start({ gb: 18 }, { checking: true });
  assert.deepEqual([state.notices, state.execs], [[], []]);
});

test("opened by the warning, the mod closes that copy and the button opens the window in its place", async () => {
  const { view } = await start({ gb: 103 });
  view.open = () => { view.opened = (view.opened ?? 0) + 1; };
  state.props = { overlay: "o1" };
  made(cxFake());
  assert.deepEqual(state.closed, ["o1"]);
  state.props = {};
  view.render(cxFake());
  view.render(cxFake());
  assert.equal(view.opened, 1);
});

async function otherBuild() {
  const { default: Other } = await import(`../main.js?build=${++builds}`);
  return Other;
}
let builds = 0;
const FOUND = { code: 0, stderr: "", stdout: "/Users/a/.herdr/worktrees/app/one\n--\n--\n--\n" };

test("a window of another build than the button's finds everything by itself and writes that down", async () => {
  const { view } = await start({ gb: 103 });
  const Newer = await otherBuild();
  const { reply } = state;
  state.reply = (command, args) => (args.includes("patchbay-disk") ? FOUND : reply(command, args));
  view.press(Object.assign(cxFake(), { spawn() {} }));
  state.props = { ...state.overlays[0].props, overlay: "o1" };
  const cx = cxFake(), popup = new Newer();
  cx.sleep = () => new Promise((done) => { setTimeout(done, 1); });
  popup.init({}, cx);
  const [[, beat]] = cx.timers;
  beat(cx);
  await new Promise((done) => { setTimeout(done, 200); });
  const shown = texts(tree(popup.render(cx)));
  assert.ok(shown.includes("103 GB free") && shown.includes("app"), shown.join("|"));
  const [error] = JSON.parse(state.files["/app/data/patchbay/disk-errors.json"]);
  assert.deepEqual([error.by, error.what], ["window", "button"]);
  await popup.close();
});

test("a window that worked by itself leaves its confirmed removals to the button, which takes them once", async () => {
  const { view } = await start({ gb: 103 });
  const Newer = await otherBuild();
  state.props = { view: "popup", overlay: "o1" };
  const cx = cxFake(), popup = new Newer();
  cx.sleep = () => new Promise(() => {});
  state.reply = (command, args) => (args.includes("patchbay-disk") ? FOUND : new Promise(() => {}));
  popup.init({}, cx);
  cx.timers[0][1](cx);
  await new Promise((done) => { setTimeout(done, 20); });
  popup.popupHandlers().remove(["/Users/a/.herdr/worktrees/app/one"], cx);
  await popup.close();
  const { ids } = state.shared["patchbay.disk.left"];
  assert.deepEqual(ids, ["/Users/a/.herdr/worktrees/app/one"]);
  state.props = {};
  const taken = [];
  view.finish = (left) => taken.push(left);
  view.render(cxFake());
  view.render(cxFake());
  assert.deepEqual(taken, [ids]);
});

test("until an answer comes the window says it is looking; only a failure is called one, with what failed and Try again", () => {
  const looking = texts(draw({ items: [], listed: false, space: null }));
  assert.ok(looking.includes("Looking how much is free"));
  assert.ok(!looking.includes("Free space could not be read") && !looking.includes("Try again"));
  const failed = draw({ items: [], listed: false, space: null, failed: { space: true, folders: true, programs: true } });
  assert.ok(["Free space could not be read", "No list of folders", "free space, folders, copies in use", "Try again"].every((text) => texts(failed).includes(text)));
  assert.ok(!texts(failed).includes("Looking for folders") && idsIn(failed).includes("pb-disk-again"));
  const measuring = texts(draw({ items: [copy("a", null, "ready")] }));
  assert.ok(measuring.includes("Measuring folders") && !measuring.some((text) => text.includes("0 MB")));
  const unsized = draw({ items: [copy("a", null, "ready", { sizeFailed: true })] });
  assert.ok(texts(unsized).includes("sizes") && texts(unsized).includes("?"));
});

const copy = (name, kb, why, over) => ({ id: name, kind: "copy", group: "app", title: "APP", name, kb, verdict: { why, base: "main", n: 2, name: "x" }, ...over });
const FILES = { id: "video", kind: "files", group: "fw", title: "ER", name: "video", kb: GB, at: null };
const draw = (over) => {
  const model = diskModel({ listed: true, space: { totalKb: 460 * GB, freeKb: 103 * GB }, ...over });
  state.handlers = [];
  return tree(diskView(model, uiOf(null), "en", {}, { now: 0 }));
};

test("Remove stands only at a ready copy: no other reason, no coordinator's folder, no copy being removed has it", () => {
  const others = ["open", "asleep", "process", "unsaved", "commits", "valuable", "locked", "unknown"].map((why) => copy(why, GB, why));
  const drawn = draw({ items: [copy("good", GB, "ready"), ...others, copy("fresh", GB, "x", { verdict: null }), copy("going", GB, "ready", { removing: true }), FILES] });
  assert.deepEqual(idsIn(drawn).filter((id) => id.startsWith("pb-disk-remove-")), ["pb-disk-remove-good"]);
  assert.ok(texts(drawn).includes("Remove 1 ready, up to 1.0 GB"));
});

test("a press on Remove only asks; the second one removes that copy, and Remove all asks for every ready one", () => {
  const items = [copy("a", GB, "ready"), copy("b", GB, "ready")];
  assert.equal(idsIn(draw({ items })).includes("pb-disk-confirm"), false);
  const one = draw({ items, asked: "a" });
  assert.ok(idsIn(one).includes("pb-disk-confirm") && texts(one).includes("Remove this working copy?"));
  assert.ok(texts(draw({ items, asked: ALL })).includes("Remove 2 working copies?"));
  assert.equal(idsIn(draw({ items: [copy("a", GB, "unsaved")], asked: "a" })).includes("pb-disk-confirm"), false);
});

test("the window is as tall as what it shows, never taller than the room above the button", () => {
  const size = FALLBACK.size, few = diskModel({ items: [copy("a", GB, "ready")], listed: true, space: null });
  const many = diskModel({ items: Array.from({ length: 30 }, (_, i) => copy(`c${i}`, GB, "asleep")), listed: true, space: null });
  assert.ok(diskHeight(few, size) < diskHeight(many, size));
  assert.equal(diskHeight(many, size, 300), 300);
});
