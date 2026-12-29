import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, resetHost, tree } from "./stubs/ui.mjs";
import { FALLBACK, uiOf } from "../lib.js";
import { BLOCK, SIZE, popupModel, popupHeight } from "../lib/model.js";
import { SHARED_KEY, SCAN_EVERY, listenCheckArgs } from "../io.js";

const { default: Ports } = await import("../main.js");
const { portsView } = await import("../ui/ports.js");

const TERMINAL = { address: "a", title: "api server", labels: { "herdr.tab": "t1" }, foreground: { pid: 1, cwd: "/x" }, program: { agent: true } };
const port = (pid, p, command, owner) => ({ pid, port: p, command, what: command, owner });
const SESSION = { kind: "session", tab: "t1" };
const PROJECT = { kind: "project", world: "w", project: "alpha" };
const APP = { kind: "app", name: "Dock" };

function view(fields = {}) {
  return Object.assign(Object.create(Ports.prototype), { known: new Map(), busy: false, bounds: null, over: null, ...fields });
}

function cxFake() {
  const cx = { notified: 0, opened: [], copied: [], stop_propagation() {}, notify() { cx.notified += 1; },
    spawn: (body) => body(cx), open_url: (url) => cx.opened.push(url), write_to_clipboard: (text) => cx.copied.push(text) };
  return cx;
}

function findById(t, id, path = "root") {
  if (Array.isArray(t)) return t.map((x, i) => findById(x, id, `${path}.${i}`)).find(Boolean) ?? null;
  if (!t || typeof t !== "object" || !t.c) return null;
  if (t.c.some(([m, v]) => m === "id" && v === id)) return { node: t, path };
  const inArgs = t.a.map((x, i) => findById(x, id, `${path}.a${i}`)).find(Boolean);
  return inArgs ?? t.c.flatMap(([, ...args], i) => args.map((x, j) => findById(x, id, `${path}.${i}.${j}`))).find(Boolean) ?? null;
}

const depth = (path) => path.split(".").length;
const handlerOf = (path, method) => state.handlers
  .find(([at, m]) => m === method && at.startsWith(`${path}.`) && depth(at) === depth(path) + 2)?.[3] ?? null;
const callOf = (node, method) => node.c.find(([m]) => m === method)?.slice(1) ?? null;

function texts(t) {
  if (Array.isArray(t)) return t.flatMap(texts);
  if (typeof t === "string") return [t];
  if (!t || typeof t !== "object" || !t.c) return [];
  return [...t.a.flatMap(texts), ...t.c.filter(([m]) => m === "child" || m === "children").flatMap(([, ...args]) => args.flatMap(texts))];
}

function popup(ports, over = {}) {
  resetHost({ props: { view: "popup", overlay: "o7", height: 0 }, terminals: [TERMINAL], shared: { [SHARED_KEY]: { ports } }, ...over });
  const v = view();
  return { v, draw: () => { state.handlers = []; return tree(v.render()); } };
}

test("the button with no shared values draws 0 in fg3", () => {
  resetHost();
  const drawn = tree(view().render());
  assert.ok(texts(drawn).includes("0"));
  assert.deepEqual(callOf(findById(drawn, "pb-ports-button").node, "text_color"), [FALLBACK.color.fg3]);
});

test("the button counts the ports not held by apps, in fg2", () => {
  resetHost({ shared: { [SHARED_KEY]: { ports: [port(1, 80, "a", SESSION), port(2, 81, "b", PROJECT), port(3, 82, "c", SESSION), port(4, 83, "d", APP)] } } });
  const drawn = tree(view().render());
  assert.ok(texts(drawn).includes("3"));
  assert.deepEqual(callOf(findById(drawn, "pb-ports-button").node, "text_color"), [FALLBACK.color.fg2]);
});

test("a click on the button opens the popup above it, right edges aligned, in zoomed px", () => {
  resetHost({ settings: { zoom: 2 } });
  const v = view();
  const drawn = tree(v.render());
  handlerOf(findById(drawn, "pb-ports-block").path, "on_mouse_down")({ bounds: { x: 1000, y: 900, width: 40, height: 24 } }, cxFake());
  handlerOf(findById(drawn, "pb-ports-button").path, "on_click")({ click_count: 1 }, cxFake());
  const [spec] = state.overlays;
  const height = SIZE.head + uiOf(null).size.row + SIZE.edge;
  const at = { x: 1040 - SIZE.width * 2, y: 900 - height * 2 - SIZE.edge };
  const anchor = { x: at.x, bottom: 900 - SIZE.edge };
  assert.deepEqual(spec, { mod: "patchbay-ports", kind: "popup", at, width: SIZE.width, height, props: { view: "popup", anchor, agents: [] } });
});

test("without a pointer over the button yet, the popup opens at the pointer", () => {
  resetHost();
  view().open(cxFake());
  assert.equal(state.overlays[0].at, "pointer");
});

test("the popup with no patchbay.ui and no patchbay.tabs names a group by its terminal's title", () => {
  const { draw } = popup([port(41, 8080, "java", SESSION)]);
  assert.ok(texts(draw()).includes("api server"));
});

test("a click on a row's stop checks the pid still listens there, sends kill to it and drops its rows", async () => {
  const { v, draw } = popup([port(41, 8080, "java", SESSION), port(41, 8081, "java", SESSION)]);
  state.reply = (command) => ({ stdout: command === "lsof" ? "41\n" : "", stderr: "", code: 0 });
  v.over = "41:8080";
  const stop = findById(draw(), "pb-port-stop-41:8080");
  handlerOf(stop.path, "on_click")({}, cxFake());
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(state.execs, [["lsof", listenCheckArgs(41, 8080)], ["kill", ["41"]]]);
  assert.deepEqual(state.shared[SHARED_KEY].ports, []);
});

test("open and copy hand the row's address to the browser and the clipboard", () => {
  const { v, draw } = popup([port(41, 8080, "java", SESSION)]);
  v.over = "41:8080";
  const drawn = draw();
  const cx = cxFake();
  handlerOf(findById(drawn, "pb-port-open-41:8080").path, "on_click")({}, cx);
  handlerOf(findById(drawn, "pb-port-copy-41:8080").path, "on_click")({}, cx);
  assert.deepEqual([cx.opened, cx.copied], [["http://localhost:8080"], ["localhost:8080"]]);
});

test("a click on a session's head selects its tab and closes the popup", () => {
  const { draw } = popup([port(41, 8080, "java", SESSION)]);
  const head = findById(draw(), "pb-port-head-s:t1");
  handlerOf(head.path, "on_click")({}, cxFake());
  assert.deepEqual(state.runs, [["tab.select", { id: "t1" }]]);
  assert.deepEqual(state.closed, ["o7"]);
});

test("a head without a session has no click", () => {
  const { draw } = popup([port(42, 4000, "ruby", PROJECT)]);
  const head = findById(draw(), "pb-port-head-p:w/alpha");
  assert.ok(head);
  assert.equal(handlerOf(head.path, "on_click"), null);
});

test("the apps line unfolds into the apps' rows and folds them back", () => {
  const { draw } = popup([port(41, 8080, "java", SESSION), port(50, 7000, "Dock", APP)]);
  assert.equal(findById(draw(), "pb-port-50:7000"), null);
  handlerOf(findById(draw(), "pb-port-apps").path, "on_click")({}, cxFake());
  assert.ok(findById(draw(), "pb-port-50:7000"));
  handlerOf(findById(draw(), "pb-port-apps").path, "on_click")({}, cxFake());
  assert.equal(findById(draw(), "pb-port-50:7000"), null);
});

function nodesWith(t, method) {
  if (Array.isArray(t)) return t.flatMap((x) => nodesWith(x, method));
  if (!t || typeof t !== "object" || !t.c) return [];
  const own = callOf(t, method) ? [t] : [];
  return [...own, ...t.c.flatMap(([, ...args]) => args.flatMap((x) => nodesWith(x, method)))];
}

test("a list block's margins and lines are BLOCK's", () => {
  const { draw } = popup([port(41, 8080, "java", SESSION), port(41, 8081, "java", SESSION)]);
  const [block] = nodesWith(draw(), "mb");
  assert.deepEqual([callOf(block, "mx"), callOf(block, "mb")], [[BLOCK.mx], [BLOCK.mb]]);
  const kids = block.c.find(([m]) => m === "children")[1];
  assert.deepEqual(callOf(kids[1], "h"), [BLOCK.line]);
});

const kidsOf = (node) => node.c.filter(([m]) => m === "child" || m === "children").flatMap(([, ...args]) => args.flat());
const drawnKids = (node) => kidsOf(node).filter((k) => k && typeof k === "object" && k.c);
const listOf = (drawn) => findById(drawn, "pb-ports-list").node;

const tk = uiOf(null);
test("the host sizes a popup by its content, so the root states its own height: the list takes what is left and scrolls, nothing in it shrinks", () => {
  resetHost({ terminals: [TERMINAL] });
  const model = popupModel({ ports: [port(41, 8080, "java", SESSION), port(50, 7000, "Dock", APP)], tabs: null, worlds: [], terminals: [TERMINAL], open: "apps" });
  const drawn = tree(portsView(model, tk, "en", {}));
  const root = findById(drawn, "pb-ports").node;
  const list = listOf(drawn);
  assert.equal(callOf(root, "size_full"), null);
  assert.deepEqual(callOf(root, "h"), [popupHeight(model, tk.size)]);
  assert.ok(callOf(list, "flex_1") && callOf(list, "overflow_y_scrollbar"));
  assert.deepEqual(callOf(list, "min_h"), [0]);
  assert.equal(callOf(list, "max_h"), null);
  const kids = drawnKids(list).flatMap((k) => (Array.isArray(k) ? k : [k]));
  assert.ok(kids.length >= 3);
  for (const kid of kids) assert.ok(callOf(kid, "flex_none"));
  for (const edge of drawnKids(root).filter((k) => k !== list)) assert.ok(callOf(edge, "flex_none"));
});

test("a move over a row marks it again, so a late leave of the row before cannot clear it", () => {
  const { v, draw } = popup([port(41, 8080, "java", SESSION), port(41, 8081, "java", SESSION)]);
  const drawn = draw();
  const first = findById(drawn, "pb-port-41:8080");
  const second = findById(drawn, "pb-port-41:8081");
  const cx = cxFake();
  handlerOf(second.path, "on_hover")(true, cx);
  handlerOf(first.path, "on_hover")(false, cx);
  assert.equal(v.over, null);
  handlerOf(second.path, "on_mouse_move")({}, cx);
  assert.equal(v.over, "41:8081");
});

const AGENT = { kind: "agent", name: "Claude Code", tab: "t1" };

test("the agents line unfolds on its own; an agent row has no Stop and no Open, and a click on it goes to its session", () => {
  const { draw } = popup([port(41, 8080, "java", SESSION), port(60, 50818, "2.1.332", AGENT), port(50, 7000, "Dock", APP)]);
  assert.equal(findById(draw(), "pb-port-60:50818"), null);
  handlerOf(findById(draw(), "pb-port-agents").path, "on_click")({}, cxFake());
  const row = findById(draw(), "pb-port-60:50818");
  assert.ok(row);
  assert.equal(findById(draw(), "pb-port-50:7000"), null);
  handlerOf(row.path, "on_mouse_move")({}, cxFake());
  assert.ok(findById(draw(), "pb-port-copy-60:50818"));
  assert.equal(findById(draw(), "pb-port-stop-60:50818"), null);
  assert.equal(findById(draw(), "pb-port-open-60:50818"), null);
  assert.ok(handlerOf(findById(draw(), "pb-port-60:50818").path, "on_click"));
});

const ANCHOR = { x: 500, bottom: 600 };
const MIXED = [port(41, 8080, "java", SESSION), port(60, 50818, "2.1.332", AGENT), port(50, 7000, "Dock", APP), port(51, 7001, "Arc", APP)];
const heightWith = (open) => popupHeight(popupModel({ ports: MIXED, tabs: null, worlds: [], terminals: [TERMINAL], open }), tk.size);

function anchoredPopup(props, settings = { zoom: 1 }) {
  resetHost({ props: { view: "popup", overlay: "o7", ...props }, settings, terminals: [TERMINAL], shared: { [SHARED_KEY]: { ports: MIXED } } });
  const v = view({ openFold: props.open ?? null, toggling: false });
  state.handlers = [];
  const clickOn = (key) => handlerOf(findById(tree(v.render()), `pb-port-${key}`).path, "on_click")({}, cxFake());
  return { v, clickOn };
}

test("unfolding a cell from an anchored popup opens a taller one above the same bottom, then closes the old: the cell stays under the pointer", () => {
  const { clickOn } = anchoredPopup({ anchor: ANCHOR }, { zoom: 2 });
  clickOn("apps");
  const height = heightWith("apps");
  assert.deepEqual(state.overlays, [{ mod: "patchbay-ports", kind: "popup", at: { x: ANCHOR.x, y: ANCHOR.bottom - height * 2 }, width: SIZE.width, height,
    props: { view: "popup", anchor: ANCHOR, open: "apps", agents: [] } }]);
  assert.deepEqual(state.closed, ["o7"]);
});

test("a click on the other cell swaps which one is open; a click on the open one folds it", () => {
  const swap = anchoredPopup({ anchor: ANCHOR, open: "apps" });
  swap.clickOn("agents");
  assert.equal(state.overlays[0].props.open, "agents");
  const fold = anchoredPopup({ anchor: ANCHOR, open: "apps" });
  fold.clickOn("apps");
  assert.deepEqual([state.overlays[0].height, "open" in state.overlays[0].props], [heightWith(null), false]);
});

test("a reopened popup never goes above 8 px from the window's top, and its bottom is kept unclamped for the next fold", () => {
  const { clickOn } = anchoredPopup({ anchor: { x: 500, bottom: 20 } });
  clickOn("apps");
  assert.deepEqual([state.overlays[0].at.y, state.overlays[0].props.anchor.bottom], [8, 20]);
});

test("a second click before the old popup closes opens no second popup", () => {
  const { clickOn } = anchoredPopup({ anchor: ANCHOR });
  clickOn("apps");
  clickOn("apps");
  assert.equal(state.overlays.length, 1);
});

test("a popup opened at the pointer unfolds in place", () => {
  const { v, clickOn } = anchoredPopup({});
  clickOn("agents");
  assert.deepEqual([state.overlays, state.closed, v.openFold], [[], [], "agents"]);
  assert.ok(findById(tree(v.render()), "pb-port-60:50818"));
});

test("the reopened popup starts with its cell open and is drawn as tall as the height it was opened with", () => {
  const { v } = anchoredPopup({ anchor: ANCHOR, open: "apps" });
  const drawn = tree(v.render());
  assert.ok(findById(drawn, "pb-port-50:7000"));
  assert.deepEqual(callOf(findById(drawn, "pb-ports").node, "h"), [heightWith("apps")]);
});

test("a click on the plug right after the popup closed is the click that closed it: it opens nothing; a later click opens", () => {
  resetHost({ shared: { "patchbay.ports.closed": Date.now() } });
  const press = () => handlerOf(findById(tree(view().render()), "pb-ports-button").path, "on_click")({ click_count: 1 }, cxFake());
  press();
  assert.deepEqual(state.overlays, []);
  resetHost({ shared: { "patchbay.ports.closed": Date.now() - 5000 } });
  press();
  assert.equal(state.overlays.length, 1);
});

test("a popup that closes says when; one that closes only to reopen taller does not", async () => {
  resetHost({ props: { view: "popup", overlay: "o7" } });
  await view({ toggling: true }).close();
  assert.equal(state.shared["patchbay.ports.closed"], undefined);
  await view({ toggling: false }).close();
  assert.ok(state.shared["patchbay.ports.closed"] > 0);
});

function lifecycleCx(over = {}) {
  const cx = { timers: [], spawns: [], ...cxFake(), timer: { every: (ms, handler) => { cx.timers.push([ms, handler]); } },
    spawn: (body) => { cx.spawns.push(body); }, sleep: () => new Promise(() => {}), ...over };
  return cx;
}

test("the button's init registers one timer every SCAN_EVERY, starts one scan, the command listener and one load of the known agents", () => {
  resetHost();
  const cx = lifecycleCx();
  view().init({}, cx);
  assert.deepEqual(cx.timers.map(([ms]) => ms), [SCAN_EVERY]);
  assert.equal(cx.spawns.length, 3);
});

const AGENT_PROGRAMS = [{ key: "claude", run: ["claude"] }, { key: "aider", run: [] }, { key: "codex", run: ["codex"] }];

test("the known agent keys load once from the host and reach the scan and the popup it opens", async () => {
  resetHost({ knownAgents: async () => AGENT_PROGRAMS, shared: { [SHARED_KEY]: { ports: [] } } });
  const v = view();
  const cx = lifecycleCx();
  v.init({}, cx);
  await cx.spawns[2](cxFake());
  assert.deepEqual([...v.agentKeys], ["claude", "codex"]);
  v.open(cxFake());
  assert.deepEqual(state.overlays[0].props.agents, ["claude", "codex"]);
});

test("a scan knows the agents' own programs by name, and finds the tab of a terminal that carries no tab label", async () => {
  const listening = "p100\ncopencode.exe\nn127.0.0.1:49374\np200\ncnode\nn*:3000\n";
  const processes = "100 10 /n/bin/opencode.exe serve --service\n10 1 opencode\n200 10 node server.js\n";
  resetHost({ knownAgents: async () => [{ key: "opencode", name: "OpenCode", run: ["opencode"] }],
    shared: { [SHARED_KEY]: { ports: [] }, "patchbay.tabs": { tabs: { tb1: { name: "Research" } } } },
    terminals: [{ address: "a1", state: "live", labels: {}, foreground: { pid: 10, cwd: "/w" }, program: { key: "opencode", agent: true, name: "OpenCode" } }],
    panes: [{ pane: "p", terminal: "a1", tab: "tb1" }], spaces: [{ id: "s", tabs: [{ id: "tb1" }] }],
    reply: (command, args) => ({ code: 0, stderr: "", stdout: { ps: processes, lsof: args.includes("-iTCP") ? listening : "" }[command] }) });
  const v = view();
  const cx = lifecycleCx();
  v.init({}, cx);
  await cx.spawns[0](cxFake());
  const rescans = [];
  await cx.spawns[2]({ ...cxFake(), spawn: (body) => rescans.push(body(cxFake())) });
  await Promise.all(rescans);
  assert.deepEqual(state.shared[SHARED_KEY].ports.map((p) => [p.port, p.owner]),
    [[3000, { kind: "session", tab: "tb1" }], [49374, { kind: "agent", name: "OpenCode", tab: "tb1" }]]);
});

test("the popup reads the known agent keys from its props, not from the host", () => {
  resetHost({ props: { view: "popup", overlay: "o9", agents: ["claude"] }, knownAgents: () => { throw new Error("asked"); } });
  const v = view();
  v.init({}, lifecycleCx({ spawn: (body) => body(cxFake()) }));
  assert.deepEqual([...v.agentKeys], ["claude"]);
});

test("until the known agents load, or when loading fails, the set is empty", async () => {
  resetHost({ knownAgents: async () => { throw new Error("no host"); } });
  const v = view();
  const cx = lifecycleCx();
  v.init({}, cx);
  assert.deepEqual([...v.agentKeys], []);
  await cx.spawns[2](cxFake());
  assert.deepEqual([...v.agentKeys], []);
});

test("a tick while the window is inactive does not scan", () => {
  resetHost({ window: { active: false } });
  const v = view();
  const cx = lifecycleCx();
  v.init({}, cx);
  v.busy = false;
  const tick = lifecycleCx();
  cx.timers[0][1](tick);
  assert.equal(tick.spawns.length, 0);
});

test("a tick while a scan is in flight is dropped; once it ends the next tick scans", async () => {
  resetHost({ window: { active: true } });
  let finish;
  state.reply = () => new Promise((resolve) => { finish = () => resolve({ stdout: "", stderr: "", code: 0 }); });
  const v = view();
  const cx = lifecycleCx();
  v.init({}, cx);
  const inFlight = cx.spawns[0](cxFake());
  const tick = lifecycleCx();
  cx.timers[0][1](tick);
  assert.deepEqual([tick.spawns.length, state.execs.length], [0, 1]);
  state.reply = null;
  finish();
  await inFlight;
  cx.timers[0][1](tick);
  assert.equal(tick.spawns.length, 1);
});

test("the open command opens the popup", async () => {
  resetHost({ commands: ["open"] });
  const cx = lifecycleCx();
  view().init({}, cx);
  cx.spawns[1](lifecycleCx({ spawn: (body) => body(cxFake()) }));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(state.overlays.length, 1);
  assert.equal(state.overlays[0].props.view, "popup");
});

test("the popup's init runs no scan and no timer", () => {
  resetHost({ props: { view: "popup", overlay: "o9" } });
  const cx = lifecycleCx({ spawn: (body) => body(cxFake()) });
  view().init({}, cx);
  assert.deepEqual([state.execs, cx.timers], [[], []]);
});

const LSOF_TWO = "p41\ncjava\nn*:8080\np42\ncnode\nn*:3000\n";
test("a stop while a scan is in flight keeps the stopped pid out of that scan's list", async () => {
  resetHost({ terminals: [TERMINAL], shared: { [SHARED_KEY]: { ports: [port(41, 8080, "java", SESSION), port(42, 3000, "node", SESSION)] } } });
  state.reply = (command) => {
    if (command === "lsof" && state.execs.length === 1) {
      state.shared[SHARED_KEY] = { ports: state.shared[SHARED_KEY].ports.filter((p) => p.pid !== 41) };
      return { stdout: LSOF_TWO, stderr: "", code: 0 };
    }
    return { stdout: "", stderr: "", code: 0 };
  };
  const v = view();
  const done = [];
  v.refresh({ spawn: (body) => done.push(body(cxFake())) });
  await Promise.all(done);
  assert.deepEqual(state.shared[SHARED_KEY].ports.map((p) => p.pid), [42]);
});

test("a stopped process that still listens comes back with the next scan", async () => {
  resetHost({ terminals: [TERMINAL], shared: { [SHARED_KEY]: { ports: [] } } });
  state.reply = (command) => ({ stdout: command === "lsof" && state.execs.length === 1 ? LSOF_TWO : "", stderr: "", code: 0 });
  const v = view();
  const done = [];
  v.refresh({ spawn: (body) => done.push(body(cxFake())) });
  await Promise.all(done);
  assert.deepEqual(state.shared[SHARED_KEY].ports.map((p) => p.pid).sort(), [41, 42]);
});

test("a scan Herdr stopped halfway ends by the clock: a later tick scans again, and its late answer is not published over the newer one", async () => {
  resetHost({ window: { active: true } });
  const realNow = Date.now, answers = [];
  state.reply = () => new Promise((resolve) => { answers.push(resolve); });
  const v = view(), start = realNow();
  try {
    const run = (body) => { body(cxFake()); };
    v.refresh({ spawn: run });
    Date.now = () => start + 44999;
    v.refresh({ spawn: run });
    assert.equal(answers.length, 1);
    Date.now = () => start + 45000;
    v.refresh({ spawn: run });
    assert.equal(answers.length, 2);
    state.reply = null;
    state.shared[SHARED_KEY] = { ports: ["newer"] };
    answers[0]({ stdout: "", stderr: "", code: 0 });
    await new Promise((resolve) => setTimeout(resolve, 5));
    assert.deepEqual(state.shared[SHARED_KEY], { ports: ["newer"] });
  } finally { Date.now = realNow; }
});
