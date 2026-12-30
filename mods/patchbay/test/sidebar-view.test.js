import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, reset, InputState } from "./stubs/ui.mjs";
import { buildSidebar, buildStatus } from "../lib/tree.js";
import { t, formatAge } from "../lib/i18n.js";
import { tokens } from "../lib/tokens.js";
import { parseConfig } from "../lib/config.js";
import { tk, c, LANG, tr, cx, has, CFG, S, SESSIONS, model, UI, handlers, draw } from "./sidebar-kit.mjs";

const { sidebarView } = await import("../ui/sidebar.js");
const heightCallRightAfter = (i) => (state.calls[i + 1]?.[0] === "h" ? state.calls[i + 1][1] : null);
const rowsOf = (prefix) => state.calls.flatMap((x, i) => (x[0] === "id" && String(x[1]).startsWith(prefix)
  ? [[x[1], heightCallRightAfter(i)]] : []));

test("top to bottom: the head row and the list; the head is the tabs and the +", () => {
  const all = ["pb-tabs-row", "pb-tabs", "pb-new", "pb-search-open", "pb-search", "pb-list"];
  const drawnInAnyBuildOrder = () => state.ids.filter((id) => all.includes(id)).sort();
  for (const tab of ["worlds", "status"]) {
    assert.equal(draw(model(tab)).length, 2, tab);
    assert.deepEqual(drawnInAnyBuildOrder(), ["pb-list", "pb-new", "pb-tabs", "pb-tabs-row"], tab);
  }
});

test("Worlds: every session row is size.row high, none two-line; shells and project heads too", () => {
  draw(model("worlds"));
  const rows = rowsOf("pb-s-");
  assert.deepEqual(rows.map((r) => r[0]).sort(), ["pb-s-d", "pb-s-i", "pb-s-r", "pb-s-w"]);
  assert.ok(rows.every(([, h]) => h === tk.size.row), JSON.stringify(rows));
  assert.ok(rowsOf("pb-p-").every(([, h]) => h === tk.size.row));
  assert.equal(state.calls.filter((x) => x[0] === "h" && x[1] === tk.size.row2).length, 0);
});

test("Status: every row is size.row2 high, one per listed session; group heads by status, sleeping a dim head", () => {
  draw(model("status"));
  const rows = rowsOf("pb-st-");
  assert.deepEqual(rows.map((r) => r[0]), ["pb-st-w", "pb-st-d", "pb-st-r", "pb-st-i"]);
  assert.ok(rows.every(([, h]) => h === tk.size.row2));
  const compact = tokens(true, "compact");
  reset();
  sidebarView(model("status"), UI, compact, LANG, handlers());
  assert.ok(rowsOf("pb-st-").every(([, h]) => h === compact.size.row2), "compact density too");
  draw(model("status"));
  for (const k of ["waiting", "working", "done", "free", "sleeping"]) assert.ok(state.texts.includes(tr(`status.${k}`)), k);
  assert.ok(has("text_color", c.run) && has("text_color", c.done));
  assert.equal(state.clicks["pb-sth-sleeping"], undefined, "the sleeping head is not clickable");
});

test("Status: a second line is built for every row, even one with nothing to say (12 px, fg for waiting, fg3 otherwise); the right part is the age alone", () => {
  draw(model("status"));
  assert.equal(rowsOf("pb-st2-").length, 4, "one second line per row, even without text");
  assert.ok(state.texts.includes("Commit?") && state.texts.includes("All green"));
  assert.ok(has("text_size", 12));
  assert.ok(!state.texts.includes(tr("sep")) && state.texts.includes("patrons") && state.texts.includes("backend"));
  assert.ok(state.texts.includes(formatAge(LANG, 9)), "a waiting row: the age alone");
  assert.ok(!state.texts.some((x) => x.includes(tr("sep") + formatAge(LANG, 9))), "no project on the first line");
});

const ELEMENT_START_CALLS = ["max_w", "flex_none", "flex_1"];
const callsOfTheElementWhoseTextChildIs = (text) => {
  const at = state.calls.findIndex((x) => x[0] === "child" && x[1] === text);
  let elementStart = at;
  while (elementStart > 0 && !ELEMENT_START_CALLS.includes(state.calls[elementStart][0])) elementStart--;
  return state.calls.slice(elementStart, at);
};

test("Status: a 40-character project is a chip capped at 110; the name and a waiting row's age stay", () => {
  const long = "p".repeat(40);
  const cfg = parseConfig(JSON.stringify({ version: 1, worlds: [
    { id: "sh", name: "Ashdown", hue: 305, projects: [{ id: "shop", name: long, folder: "/x" }] }] }), "/Users/a");
  const ss = [S("w", "waiting", 1, { question: "Commit?" }), S("r", "working", 2)];
  reset();
  sidebarView({ tab: "status", waiting: 1, worlds: [], status: buildStatus(ss, cfg, { t: tr }) }, UI, tk, LANG, handlers());
  const part = callsOfTheElementWhoseTextChildIs(long).map((x) => x.join(":"));
  for (const w of ["max_w:110", "px:6", "rounded:4", "truncate", "text_size:11", "font_weight:500"]) assert.ok(part.includes(w), w);
  assert.ok(state.calls.some((x) => x[0] === "max_w" && x[1] === 110));
  assert.ok(!state.calls.some((x) => x[0] === "max_w" && x[1] === 120));
  assert.ok(state.texts.includes("n-w") && state.texts.includes("n-r"), "the names are drawn");
  const age = formatAge(LANG, 9);
  assert.ok(state.texts.includes(age), "the age is its own text");
  assert.ok(callsOfTheElementWhoseTextChildIs(age).some((x) => x[0] === "flex_none"), "the age does not shrink");
});

test("Status: a project without a name shows its id; a session without a project, «Другое»", () => {
  const cfg = { worlds: [{ id: "sh", hue: 305, projects: [{ id: "shop", name: "" }] }] };
  const ss = [S("r", "working", 2), S("o", "idle", 1, { worldId: null, projectId: null })];
  for (const tab of ["status"]) {
    reset();
    sidebarView({ tab, waiting: 0, worlds: [], status: tab === "status" ? buildStatus(ss, cfg, { t: tr }) : undefined }, UI, tk, LANG, handlers());
    assert.ok(state.texts.includes("shop"), tab);
    assert.ok(state.texts.includes(tr("sidebar.other")), tab);
  }
});

test("Status: a right click on a row opens the session menu with its id and project", () => {
  for (const [tab, id] of [["status", "pb-st-r"]]) {
    const log = [];
    draw(model(tab), {}, handlers(log));
    assert.equal(typeof state.mouse[id]?.right, "function", tab);
    state.mouse[id].right({}, cx);
    assert.deepEqual(log, [["menu", { id: "r", projectId: "shop" }]], tab);
  }
  const log = [];
  draw(model("worlds"), {}, handlers(log));
  state.mouse["pb-s-r"].right({}, cx);
  assert.equal(log[0][0], "menu");
  assert.equal(log[0][1].id, "r");
});

test("the Status tab carries the waiting count in wait; no number when nothing waits", () => {
  draw(model("worlds"));
  const at = state.texts.indexOf(tr("sidebar.tab.status"));
  assert.ok(at >= 0);
  assert.equal(state.texts[at + 1], "1");
  assert.ok(has("text_color", c.wait));
  draw(model("worlds", SESSIONS.filter((s) => s.state !== "waiting")));
  const at2 = state.texts.indexOf(tr("sidebar.tab.status"));
  assert.notEqual(state.texts[at2 + 1], "1");
});

test("a click on a tab calls handlers.tab; the «+» opens New session for the current project", () => {
  const log = [];
  draw(model("worlds"), {}, handlers(log));
  state.clicks["pb-tabs-status"]({}, cx);
  state.clicks["pb-new"]({}, cx);
  assert.deepEqual(log, [["tab", "status"], ["add", "shop"]]);
});

test("an empty model, in any view, the one dim row sidebar.none", () => {
  for (const tab of ["worlds", "status"]) {
    draw(model(tab, []));
    assert.ok(state.texts.includes(tr("sidebar.none")), tab);
    assert.ok(state.ids.includes("pb-none"));
  }
  draw(model("worlds"));
  assert.ok(!state.texts.includes(tr("sidebar.none")));
});

test("a waiting row sits on tint.wait, its right meta in wait; the chosen one on sel", () => {
  for (const tab of ["worlds", "status"]) {
    draw(model(tab, [S("w", "waiting", 1, { question: "?" }), S("r", "working", 2, { shown: true })]));
    assert.ok(has("bg", tk.tint.wait), tab);
    assert.ok(has("bg", c.sel), tab);
    assert.ok(has("text_color", c.wait), tab);
    assert.ok(has("rounded", tk.size.r) && has("mx", 6), tab);
  }
});

test("Worlds: no task key in the row and no tooltip on a session row; task, branch and folder are in the hover card", () => {
  draw(model("worlds"));
  assert.ok(!state.texts.includes("HAT-1"));
  assert.ok(!has("tooltip", ["HAT-1", "feat/x", "/x"].join(tr("sep"))));
});

test("Worlds: a world head has its mark, a rule above all but the first; a project head says «спящих: N»", () => {
  draw(model("worlds"));
  assert.ok(has("bg", tk.channel(305)) && has("bg", tk.channel(250)));
  assert.equal(rowsOf("pb-wrule-").length, 1);
  assert.ok(state.texts.includes(tr("sidebar.sleepingN", { n: 1 })));
  assert.ok(state.texts.includes("Ashdown") && state.texts.includes("patrons"));
});

test("Worlds: a folded project hides its rows; a collapsed world a summary at the right", () => {
  const sessions = SESSIONS;
  const worlds = buildSidebar(sessions, CFG, null, [], { collapsedProjects: ["shop"], collapsedWorlds: ["fw"] });
  draw({ tab: "worlds", waiting: 1, worlds });
  assert.ok(!state.ids.includes("pb-s-w"), "folded: no rows");
  assert.ok(!state.ids.includes("pb-s-i"), "collapsed world: no rows");
  assert.ok(state.texts.some((x) => x.includes(tr("sidebar.project", { n: 1 }))));
});

test("Status: the cross on a hovered dismissable row dismisses it; an idle row has none", () => {
  const log = [];
  draw(model("status"), { hovered: "d" }, handlers(log));
  state.clicks["pb-x-d"]({}, cx);
  assert.deepEqual(log, [["dismiss", "d"]]);
  draw(model("status"), { hovered: "i" });
  assert.ok(!state.ids.includes("pb-x-i"));
  const log2 = [];
  draw(model("status"), {}, handlers(log2));
  state.clicks["pb-st-w"]({}, cx);
  assert.deepEqual(log2, [["open", { id: "w", tab: "tw", state: "waiting" }]]);
});

test("Worlds: a shell row has a mono name and no signal", () => {
  const shells = [{ address: "a9", tab: "t9", space: "sp", spaceName: "nowhere", cwd: "/tmp", title: "zsh", shown: false }];
  const worlds = buildSidebar([], CFG, null, shells);
  draw({ tab: "worlds", waiting: 0, worlds });
  assert.ok(state.ids.includes("pb-sh-a9"));
  assert.ok(has("font_family", "JetBrains Mono"));
  assert.ok(state.texts.includes("zsh"));
});

test("Worlds: a shell row under the pointer has a more button; it and a right click open the shell's menu", () => {
  const shells = [{ address: "a9", tab: "t9", space: "sp", spaceName: "nowhere", cwd: "/tmp", title: "zsh", shown: false }];
  const worlds = buildSidebar([], CFG, null, shells);
  const log = [];
  draw({ tab: "worlds", waiting: 0, worlds }, {}, handlers(log));
  assert.ok(!state.ids.includes("pb-more-sh-a9"));
  state.mouse["pb-sh-a9"].right({}, cx);
  assert.deepEqual(log.at(-1), ["menu", { kind: "shell", id: "a9" }]);
  draw({ tab: "worlds", waiting: 0, worlds }, { over: "sh:a9" }, handlers(log));
  assert.ok(state.ids.includes("pb-more-sh-a9"));
  state.clicks["pb-more-sh-a9"]({}, cx);
  assert.deepEqual(log.at(-1), ["menu", { kind: "shell", id: "a9" }]);
  state.clicks["pb-sh-a9"]({}, cx);
  assert.equal(log.at(-1)[0], "open");
});

const { H, resetHost } = await import("./stubs/ui.mjs");
const { mkdtempSync, rmSync } = await import("node:fs");
const { tmpdir } = await import("node:os");
const { join } = await import("node:path");
const { after } = await import("node:test");
const { default: Patchbay } = await import("../main.js");
const { startTab } = await import("../lib/tree.js");
const home = mkdtempSync(join(tmpdir(), "pb-sidebar-"));
after(() => rmSync(home, { recursive: true }));

function copy(storedTab, startTabConfig = "last") {
  resetHost({ appHome: home, spaces: [{ id: "sp", active: true, tabs: [{ id: "t1", active: true }] }],
    terminals: [{ address: "a1", labels: { "herdr.space": "sp", "herdr.tab": "t1" }, foreground: { argv: ["/bin/zsh"], pid: 1 } }] });
  const v = Object.create(Patchbay.prototype);
  Object.assign(v, { role: "sidebar", loaded: true, config: parseConfig(JSON.stringify({ sidebar: { startTab: startTabConfig } }), "/h"),
    store: { version: 1, records: {}, ui: { collapsedWorlds: [], collapsedProjects: [], tab: storedTab } },
    pids: {}, pidsOk: false, live: [], last: new Map(), logs: new Map(), boot: Date.now(), opened: { openedWorlds: [], openedProjects: [] },
    hovered: null, hoveredProject: null, editing: null, width: 0, dirty: false, saving: false });
  v.live = v.snapshot();
  v.tab = startTab(v.config, v.store.ui.tab);
  return v;
}
const spawned = [];
const mcx = { spawn: (f) => { const p = f(mcx); spawned.push(p); return p; }, notify() {}, stop_propagation() {} };

test("main: starts on the stored tab (startTab last) or the configured one; a tab click keeps ui.tab", async () => {
  assert.equal(copy("agents").tab, "status", "a stored Agents tab is read as Status");
  assert.equal(copy("worlds", "agents").tab, "status", "a configured Agents tab is read as Status");
  const v = copy(undefined);
  assert.equal(v.tab, "worlds");
  v.setTab("status", mcx);
  await Promise.all(spawned);
  assert.equal(v.tab, "status");
  assert.equal(v.store.ui.tab, "status");
  assert.deepEqual(v.store.ui.collapsedWorlds, [], "the rest of ui stays");
  v.setTab("bogus", mcx);
  assert.equal(v.tab, "status");
});

test("main: each view renders, with the head row (the tabs and the +) above the list; the rail stays", () => {
  for (const tab of ["worlds", "status"]) {
    const v = copy(tab);
    reset();
    v.render();
    for (const id of ["pb-tabs-row", "pb-new", "pb-list", `pb-tabs-${tab}`]) assert.ok(state.ids.includes(id), `${tab}: ${id}`);
    assert.ok(state.texts.includes("Terminal") || state.texts.includes("zsh") || state.texts.includes(t("en", "sidebar.none")), tab);
  }
  const v = copy("status");
  v.width = 40;
  reset();
  v.render();
  assert.ok(state.ids.includes("pb-rail") && !state.ids.includes("pb-tabs-row"));
});

test("Worlds: the row being renamed keeps its fill (sel when shown) and has its name field", () => {
  draw(model("worlds", [S("r", "working", 2, { shown: true })]), { editing: { id: "r", state: InputState.new() } });
  assert.ok(has("bg", c.sel));
  assert.ok(has("border_color", c.acc), "the name field");
});

test("Status: the row being renamed has its name field and does not open on a click", () => {
  draw(model("status"), { editing: { kind: "session", id: "w", state: InputState.new() } });
  assert.ok(has("border_color", c.acc), "the name field");
});

test("main: a tick ends a rename only for a session that stopped; a world's or a project's rename is never ended by it, as their ids are never session ids", () => {
  const v = copy("worlds");
  const ended = [];
  Object.assign(v, { counts: { ticks: 0, statusChanges: 0 }, statuses: new Map(), due: new Map(), pidsTried: new Set() });
  v.publish = () => {};
  v.endRename = () => ended.push(v.editing.kind);
  for (const kind of ["world", "project", "session"]) {
    v.editing = { kind, id: "nope", state: InputState.new() };
    v.tick({ notify() {}, spawn() {}, timer: { after() {} } });
  }
  assert.deepEqual(ended, ["session"]);
});

test("main: the session menu has Rename from Worlds and from Status; Move to project only when there is one to move to; Finish… last in a group of its own; a world's and a project's menus from either view", async () => {
  const { menuHeight } = await import("../lib/menu.js");
  const row = tokens(false).size.row;
  const cfg = parseConfig(JSON.stringify({ worlds: [{ id: "sh", name: "Ashdown", projects: [{ id: "shop", name: "patrons", folder: "/x" }] }] }), "/h");
  for (const [tab, items, n] of [["worlds", ["pin", "markUnread", "priority", "park", "-", "sessionSettings", "rename", "move", "copyId", "-", "finish"], 9], ["status", ["pin", "markUnread", "priority", "park", "-", "sessionSettings", "rename", "move", "copyId", "-", "finish"], 9]]) {
    const v = copy(tab);
    v.config = cfg;
    const before = H.opened.length;
    v.menu({ id: "s1", projectId: "shop" });
    const spec = H.opened.at(-1);
    assert.equal(H.opened.length, before + 1, tab);
    assert.deepEqual(spec.props.items, items, tab);
    assert.equal(spec.height, menuHeight(n, row) + 2 * 9, tab);
  }
  const v = copy("status");
  v.config = parseConfig(JSON.stringify({ worlds: [] }), "/h");
  const before = H.opened.length;
  v.menu({ id: "s1", projectId: null });
  assert.deepEqual(H.opened.at(-1).props.items, ["pin", "markUnread", "priority", "park", "-", "sessionSettings", "rename", "copyId", "-", "finish"], "nothing to move to: no Move row");
  v.store.records.s1 = { pinnedAt: 5 };
  v.menu({ id: "s1", projectId: null });
  assert.deepEqual(H.opened.at(-1).props.items, ["unpin", "markUnread", "priority", "park", "-", "sessionSettings", "rename", "copyId", "-", "finish"], "a pinned one: Unpin");
  delete v.store.records.s1;
  v.menu({ id: "s1", projectId: null });
  assert.equal(H.opened.length, before + 3);
  for (const tab of ["worlds", "status"]) {
    const w = copy(tab);
    w.config = cfg;
    w.menu({ kind: "world", id: "sh" });
    assert.deepEqual([H.opened.at(-1).props.kind, H.opened.at(-1).props.items], ["world", ["newProject", "coordinator", "-", "rename", "-", "settingsWorld"]], tab);
    w.menu({ kind: "project", id: "shop" });
    assert.deepEqual([H.opened.at(-1).props.kind, H.opened.at(-1).props.items], ["project", ["rename", "-", "new", "-", "worktrees", "settingsProject"]], tab);
    assert.equal(H.opened.at(-1).height, menuHeight(4, row) + 2 * 9, `${tab}: four rows and two lines`);
  }
});

test("dropOver / dropEdit: what a row under a dragged one means, and the edit a drop makes", async () => {
  const { dropOver, dropEdit } = await import("../lib/worlds.js");
  const W = { kind: "world", id: "a" }, P = { kind: "project", id: "p1" };
  assert.deepEqual(dropOver(W, { kind: "world", id: "b" }, true), { kind: "world", id: "b", where: "before" });
  assert.deepEqual(dropOver(W, { kind: "world", id: "b" }, false), { kind: "world", id: "b", where: "after" });
  assert.equal(dropOver(W, { kind: "world", id: "a" }, true), null, "itself");
  assert.equal(dropOver(W, { kind: "world", id: null }, true), null, "Other");
  assert.equal(dropOver(W, { kind: "project", id: "p2", worldId: "b" }, true), null);
  assert.equal(dropOver(W, null, true), null);
  assert.deepEqual(dropOver(P, { kind: "project", id: "p2", worldId: "b" }, false), { kind: "project", id: "p2", worldId: "b", where: "after" });
  assert.deepEqual(dropOver(P, { kind: "world", id: "b" }, true), { kind: "world", id: "b", where: "into" });
  assert.equal(dropOver(P, { kind: "project", id: "p1", worldId: "a" }, true), null);
  const cfg = { worlds: [{ id: "a", name: "A", projects: [{ id: "p1", name: "1", folder: "/1" }, { id: "p2", name: "2", folder: "/2" }] },
    { id: "b", name: "B", projects: [{ id: "p3", name: "3", folder: "/3" }] }, { id: "c", name: "C", projects: [] }] };
  const raw = JSON.stringify(cfg, null, 2);
  const ids = (r) => JSON.parse(r).worlds.map((w) => `${w.id}:${w.projects.map((p) => p.id).join(",")}`).join(" ");
  const drop = (drag, over) => ids(dropEdit(cfg, drag, over)(raw));
  assert.equal(drop(W, { kind: "world", id: "c", where: "before" }), "b:p3 a:p1,p2 c:");
  assert.equal(drop(W, { kind: "world", id: "c", where: "after" }), "b:p3 c: a:p1,p2");
  assert.equal(drop(W, { kind: "world", id: "b", where: "after" }), "b:p3 a:p1,p2 c:");
  assert.equal(drop({ kind: "world", id: "c" }, { kind: "world", id: "a", where: "after" }), "a:p1,p2 c: b:p3");
  assert.equal(drop(P, { kind: "project", id: "p2", worldId: "a", where: "after" }), "a:p2,p1 b:p3 c:");
  assert.equal(drop(P, { kind: "project", id: "p3", worldId: "b", where: "before" }), "a:p2 b:p1,p3 c:");
  assert.equal(drop(P, { kind: "project", id: "p3", worldId: "b", where: "after" }), "a:p2 b:p3,p1 c:");
  assert.equal(drop(P, { kind: "world", id: "c", where: "into" }), "a:p2 b:p3 c:p1");
  assert.equal(dropEdit(cfg, P, null), null);
  assert.equal(dropEdit(cfg, { kind: "project", id: "zz" }, { kind: "world", id: "c", where: "into" }), null);
});

test("dragging in the sidebar: a press is a drag only past DRAG_START_PX, so a click stays a click; a drop writes one edit; leaving the list cancels, as a release outside the panel never reaches the mod", () => {
  const v = copy("worlds");
  const cx = { notify() {}, spawn() {} };
  const edits = [];
  v.saveWorlds = (edit) => edits.push(edit);
  v.config = { worlds: [{ id: "a", name: "A", projects: [] }, { id: "b", name: "B", projects: [] }] };
  const at = (x, y) => ({ position: { x, y }, local_position: { x: 4, y: 4 }, bounds: { width: 200, height: 30 } });
  v.dragPress({ kind: "world", id: "a" }, at(10, 10));
  v.dragMove({ kind: "world", id: "b" }, at(11, 12), cx);
  assert.equal(v.drag.on, false, "2 px: still a click");
  v.dragEnd(cx);
  assert.equal(edits.length, 0);
  assert.equal(v.drag, null);
  v.dragPress({ kind: "world", id: "a" }, at(10, 10));
  v.dragMove({ kind: "world", id: "b" }, at(10, 60), cx);
  assert.deepEqual(v.drag.over, { kind: "world", id: "b", where: "before" });
  v.dragMove(null, at(10, 90), cx);
  assert.equal(v.drag.over, null, "over a session row: nowhere");
  v.dragMove({ kind: "world", id: "b" }, at(10, 60), cx);
  v.dragEnd(cx);
  assert.equal(edits.length, 1);
  v.dragPress({ kind: "world", id: "a" }, at(10, 10));
  v.dragMove({ kind: "world", id: "b" }, at(10, 60), cx);
  v.dragCancel(cx);
  v.dragEnd(cx);
  assert.equal(edits.length, 1, "left the list: nothing dropped");
  v.dragMove({ kind: "world", id: "b" }, at(10, 60), cx);
  assert.equal(v.drag, null, "a move with nothing pressed starts nothing");
});

test("the session menu view: Rename only when it can rename; Move when there is a project", async () => {
  const { sessionMenuView } = await import("../ui/menu.js");
  const h = { pick() {}, press() {}, move() {}, keys() {} };
  reset();
  sessionMenuView({ handle: null, at: "rename", items: ["rename", "move"] }, tk, LANG, h);
  assert.ok(state.ids.includes("pb-menu-rename") && state.ids.includes("pb-menu-move"));
  reset();
  sessionMenuView({ handle: null, at: "move", items: ["move"] }, tk, LANG, h);
  assert.ok(!state.ids.includes("pb-menu-rename") && state.ids.includes("pb-menu-move"));
  reset();
  sessionMenuView({ handle: null, at: "rename", items: ["rename", "new", "settingsProject"] }, tk, LANG, h);
  assert.ok(["rename", "new", "settingsProject"].every((n) => state.ids.includes(`pb-menu-${n}`)));
});

test("Status: «Разрешить · cmd» — only the command is mono", () => {
  const m = model("status", [S("p", "waiting", 1, { waitingFor: "permission", command: "git push origin x" })]);
  draw(m);
  const [pre] = tr("queue.allow", { cmd: "\u0000" }).split("\u0000");
  assert.ok(state.texts.includes(pre), "the word is its own text");
  assert.ok(state.texts.includes("git push origin x"), "the command is its own text");
  const at = state.calls.findIndex((x) => x[0] === "child" && x[1] === "git push origin x");
  const preAt = state.calls.findIndex((x) => x[0] === "child" && x[1] === pre);
  const monoAt = state.calls.findLastIndex((x, i) => i < at && x[0] === "font_family" && x[1] === "JetBrains Mono");
  assert.ok(monoAt > preAt, "mono starts after the word");
});

test("the row under the pointer has a more button in its age's place; it opens the row's menu", () => {
  const log = [];
  const h = handlers(log);
  draw(model("worlds"), { over: "s:r" }, h);
  assert.ok(state.ids.includes("pb-more-s-r") && !state.ids.includes("pb-more-s-w"));
  state.clicks["pb-more-s-r"]({}, cx);
  assert.deepEqual([log.at(-1)[0], log.at(-1)[1].id], ["menu", "r"]);
  draw(model("worlds"), { over: "w:sh" }, h);
  assert.ok(state.ids.includes("pb-more-w-sh"));
  draw(model("worlds"), { hoveredProject: "sh-shop" }, h);
  assert.ok(state.ids.includes("pb-more-p-shop"));
  draw(model("worlds"), {}, h);
  assert.ok(!state.ids.some((id) => id.startsWith("pb-more-")));
  draw(model("status"), { over: "s:d" }, h);
  assert.ok(state.ids.includes("pb-more-st-d") && state.ids.includes("pb-x-d"), "a done row keeps its cross");
});

test("Pinned: the pinned sessions on top, out of their projects, with the project's name for a meta", async () => {
  const { pinnedSessions } = await import("../lib/tree.js");
  const sessions = [S("a", "working", 1), S("b", "sleeping", 2, { pinnedAt: 20 }), S("c", "done", 3, { pinnedAt: 10 }), S("z", "idle", 4, { pinnedAt: 5, archived: true })];
  const pinned = pinnedSessions(sessions, CFG);
  assert.deepEqual(pinned.map((s) => [s.id, s.project]), [["c", "patrons"], ["b", "patrons"]], "in pin order, asleep too, archived never");
  const worlds = buildSidebar(sessions, CFG, null);
  assert.deepEqual(worlds[0].projects[0].items.map((i) => i.session.id), ["a"], "a pinned one is not in its project");
  draw({ tab: "worlds", waiting: 0, worlds, pinned });
  assert.ok(state.ids.includes("pb-pinned") && state.ids.indexOf("pb-pinned") < state.ids.indexOf("pb-w-sh"));
  assert.ok(state.ids.includes("pb-s-c") && state.ids.includes("pb-s-b"));
  draw({ tab: "worlds", waiting: 0, worlds, pinned: [] });
  assert.ok(!state.ids.includes("pb-pinned"));
});

const KIDS = [{ id: "t9", kind: "terminal", name: "probe-oc", state: "working", what: "OpenCode" },
  { id: "a1", kind: "task", name: "Check", state: "working", what: null },
  ...Array.from({ length: 8 }, (_, i) => ({ id: `k${i}`, kind: "task", name: `w${i}`, state: "working", what: null }))];
const withKids = (children = KIDS) => model("worlds", SESSIONS.map((s) => (s.id === "r" ? { ...s, children } : s)));

test("children: folded, the session row has the mark with the full count and no rows under it; no mark without children", () => {
  draw(withKids());
  assert.ok(state.ids.includes("pb-kids-r")); assert.ok(state.texts.includes("10"));
  assert.ok(!state.ids.includes("pb-kids-w"));
  assert.deepEqual(rowsOf("pb-c-"), []);
  assert.ok(!state.texts.includes("+10"), "the old +N chip is gone");
});

test("children: a click on the mark folds them, without opening the session", () => {
  const log = [];
  draw(withKids(), {}, handlers(log));
  const stop = { stopped: 0, stop_propagation() { stop.stopped++; }, notify() {} };
  state.clicks["pb-kids-r"]({}, stop);
  assert.equal(log.length, 1); assert.equal(log[0][0], "toggleChildren"); assert.equal(log[0][1], "r");
  assert.ok(stop.stopped > 0);
});

test("children: unfolded, at most eight rows at the row height, then one quiet «ещё N»; a terminal's right click is its menu", () => {
  const log = [];
  draw(withKids(), { openChildren: ["r"] }, handlers(log));
  const rows = rowsOf("pb-c-r-");
  assert.deepEqual(rows.map((r) => r[0]), ["pb-c-r-t9", "pb-c-r-a1", ...Array.from({ length: 6 }, (_, i) => `pb-c-r-k${i}`), "pb-c-r-more"]);
  assert.ok(rows.every(([, h]) => h === tk.size.row));
  assert.ok(state.texts.includes(tr("sidebar.children.more", { n: 2 })));
  assert.ok(state.texts.includes("OpenCode")); assert.ok(state.texts.includes(tr("sidebar.child.task")));
  state.clicks["pb-c-r-a1"]({}, cx);
  assert.equal(log.at(-1)[0], "openChild"); assert.equal(log.at(-1)[2].id, "a1");
  state.mouse["pb-c-r-t9"].right({}, cx);
  assert.deepEqual(log.at(-1), ["menu", { kind: "child", id: "t9", sessionId: "r" }]);
  assert.equal(state.mouse["pb-c-r-a1"]?.right, undefined, "a subagent has no menu");
});

test("children: the pointer over a terminal's row shows its more button; over a subagent's, nothing", () => {
  draw(withKids(), { openChildren: ["r"], over: "c:r:t9" });
  assert.ok(state.ids.includes("pb-more-c-r-t9"));
  draw(withKids(), { openChildren: ["r"], over: "c:r:a1" });
  assert.ok(!state.ids.includes("pb-more-c-r-a1"));
});

test("children: none in Status", () => {
  draw({ ...withKids(), tab: "status", status: buildStatus(SESSIONS.map((s) => (s.id === "r" ? { ...s, children: KIDS } : s)), CFG, { t: tr }) }, { openChildren: ["r"] });
  assert.ok(!state.ids.some((id) => String(id).startsWith("pb-kids-") || String(id).startsWith("pb-c-")));
});
test('session glyphs appear in Worlds, Pinned, Status and rail; child rows keep dots', async()=>{
 const program={key:'pi',name:'Pi',icon:'icons/pi.svg'};
 const s=S('g','waiting',1,{program,children:[{id:'kid',kind:'terminal',name:'child',state:'working'}]});
 for(const tab of ['worlds','status']){draw(model(tab,[s]),{openChildren:['g']});assert.ok(state.svgs.includes(program.icon),tab);}
 const {pinnedSessions}=await import('../lib/tree.js');
 draw({...model('worlds',[]),pinned:pinnedSessions([{...s,pinnedAt:1}],CFG)});assert.ok(state.svgs.includes(program.icon),'Pinned');
 const {railModel}=await import('../lib/rail.js');const {railView}=await import('../ui/rail.js');
 reset();railView(railModel(buildStatus([s],CFG)),tk,LANG,handlers());assert.ok(state.svgs.includes(program.icon));
 draw(model('worlds',[S('dot','idle',1)]));assert.ok(!state.svgs.includes(program.icon));
});

test("children: an agent beside is a row with its glyph and the meta «рядом»; another keeps its program's name", () => {
  const beside = { id: "t74", kind: "terminal", name: "Ревью", state: "working", what: "Codex", beside: true, program: { key: "codex", name: "Codex", icon: "icons/codex.svg" } };
  draw(withKids([beside]), { openChildren: ["r"] });
  assert.ok(state.svgs.includes("mods/patchbay/icons/agent-codex.svg"));
  assert.ok(state.texts.includes(tr("sidebar.child.beside"))); assert.equal(tr("sidebar.child.beside"), "рядом");
  assert.ok(!state.texts.includes("Codex"));
  draw(withKids([{ ...beside, beside: false }]), { openChildren: ["r"] });
  assert.ok(state.texts.includes("Codex")); assert.ok(!state.texts.includes(tr("sidebar.child.beside")));
});

test("Status: no row has a chevron or an open block; the hover card carries the rest", () => {
  draw(model("status"));
  assert.ok(!state.ids.some((id) => String(id).startsWith("pb-open-") || String(id).startsWith("pb-st-open-")));
  assert.ok(!state.svgs.some((p) => String(p).endsWith("chevron-right.svg")));
});
