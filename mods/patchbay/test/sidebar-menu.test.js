import "./stubs/hooks.mjs";
import { test, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost } from "./stubs/ui.mjs";
import { parseConfig } from "../lib/config.js";
import { menuItems, moveRows, unreadItem, MENU } from "../lib/menu.js";
import { pin, unpin, moveTo, markSeen, markUnread, markRead } from "../lib/store.js";

const { default: Patchbay } = await import("../main.js");

const NOW = Date.UTC(2026, 10, 15, 12);
mock.timers.enable({ apis: ["Date"], now: NOW });
after(() => mock.timers.reset());
const worlds = (...ids) => ({ worlds: [{ id: "w", name: "W", projects: ids.map((id) => ({ id, name: id.toUpperCase(), folder: `/h/${id}` })) }] });
const CONFIG = parseConfig(JSON.stringify(worlds("a", "b")), "/h");

beforeEach(() => resetHost({ home: "/h" }));

function sidebar(fields = {}) {
  return Object.assign(Object.create(Patchbay.prototype), { role: "sidebar", loaded: true, config: CONFIG, store: { version: 1, records: {} },
    live: [], knownKeys: new Set(), logs: new Map(), published: {}, dirty: false, saving: false, ...fields });
}
const menuOf = (v, s) => { H.opened.length = 0; v.menu(s); return H.opened[0]; };

test("menu: a world whose coordinator runs another agent than the chosen one offers the restart too", () => {
  const coordinator = { id: "s1", coordinates: "w", program: { key: "claude" } };
  const chosen = { ...CONFIG, coordinator: { agent: "codex", agentChosen: true } };
  const groups = (config) => menuOf(sidebar({ config, listed: () => [coordinator] }), { kind: "world", id: "w" }).props.items;
  assert.ok(groups(chosen).includes("restartCoordinator"));
  assert.ok(!groups({ ...CONFIG, coordinator: { agent: "codex" } }).includes("restartCoordinator"), "nobody chose it");
});

test("menu: world, project, child and shell rows have their groups", () => {
  const v = sidebar();
  const table = [
    [{ kind: "world", id: "w" }, [["newProject", "coordinator"], ["rename"], ["settingsWorld"]]],
    [{ kind: "project", id: "a" }, [["rename"], ["new"], ["worktrees", "settingsProject"]]],
    [{ kind: "child", id: "t9", sessionId: "S" }, [["showChild"], ["closeChild"]]],
    [{ kind: "shell", id: "t3" }, [["closeShell"]]],
  ];
  for (const [s, groups] of table) {
    const spec = menuOf(v, s);
    assert.deepEqual(spec.props.items, menuItems(groups), s.kind);
    assert.equal(spec.props.kind, s.kind);
    assert.equal(spec.props.id, s.id);
    assert.deepEqual(spec.props.rows, []);
    assert.equal(spec.props.sessionId, s.kind === "child" ? "S" : undefined);
    assert.equal(spec.kind, "popup");
    assert.equal(spec.at, "pointer");
    assert.equal(spec.width, MENU.width);
    assert.equal(spec.props.role, "menu");
    assert.equal(spec.props.view, "menu");
  }
  const spec = menuOf(v, { id: "s1", projectId: "a" });
  assert.equal(spec.props.kind, "session", "no kind: a session");
  assert.deepEqual(spec.props.rows, moveRows(CONFIG, "a"));
  assert.deepEqual(spec.props.items, menuItems([["pin", "markUnread", "priority", "park"], ["sessionSettings", "rename", "move", "copyId"], ["finish"]]));
});

test("menu: a session's rows are pin, rename and move, finish; pinned shows unpin; a list with no project, no move", () => {
  const live = (extra) => [{ id: "s1", address: "a1", ...extra }];
  const items = (v) => menuOf(v, { id: "s1", projectId: "a" }).props.items;
  assert.deepEqual(items(sidebar({ live: live({}) })), menuItems([["pin", "markUnread", "priority", "park"], ["sessionSettings", "rename", "move", "copyId"], ["finish"]]), "no agent beside in the menu");
  const pinned = { version: 1, records: { s1: { pinnedAt: 5 } } };
  assert.deepEqual(items(sidebar({ store: pinned })), menuItems([["unpin", "markUnread", "priority", "park"], ["sessionSettings", "rename", "move", "copyId"], ["finish"]]));
  const unpinned = { version: 1, records: { s1: { pinnedAt: 0 } } };
  assert.deepEqual(items(sidebar({ store: unpinned })), menuItems([["pin", "markUnread", "priority", "park"], ["sessionSettings", "rename", "move", "copyId"], ["finish"]]));
  const empty = parseConfig("{}", "/h");
  assert.deepEqual(items(sidebar({ config: empty })), menuItems([["pin", "markUnread", "priority", "park"], ["sessionSettings", "rename", "copyId"], ["finish"]]), "no project to move to");
});

test("unreadItem: nothing for working and waiting; mark read for done or an unread mark; otherwise mark unread", () => {
  assert.equal(unreadItem("working", {}), null);
  assert.equal(unreadItem("waiting", {}), null);
  assert.equal(unreadItem("idle", { seenAt: 5 }), "markUnread");
  assert.equal(unreadItem("done", {}), "markRead");
  assert.equal(unreadItem("idle", { unreadAt: 9, seenAt: 5 }), "markRead");
  assert.equal(unreadItem("waiting", { unreadAt: 9, seenAt: 5 }), "markRead", "a seen question marked unread can be marked read again");
});

test("menu: an idle session's first group is pin and mark unread", () => {
  const v = sidebar({ live: [{ id: "s1", address: "a1" }] });
  assert.deepEqual(menuOf(v, { id: "s1", projectId: "a" }).props.items.slice(0, 2), ["pin", "markUnread"]);
});

test("menu: a coordinator has no rename row (it has no row in «Миры» to rename in); the name is edited in its session settings", () => {
  const coord = { id: "s1", state: "idle", coordinates: "w" };
  const v = sidebar({ sessions: () => [coord] });
  assert.equal(menuOf(v, { id: "s1", projectId: "a" }).props.items.includes("rename"), false);
  const ordinary = sidebar({ sessions: () => [{ id: "s1", state: "idle" }] });
  assert.ok(menuOf(ordinary, { id: "s1", projectId: "a" }).props.items.includes("rename"));
});

const BARE = "t-t8z-93840";
const OPENCODE = { id: BARE, address: "t8z", agent: "opencode", pid: 93840, dir: "/h/a" };
const START_LINE = "Mon Nov 16 15:27:01 2026\n";
const START_MS = Date.UTC(2026, 10, 16, 15, 27, 1);

test("menu: a session with its agent's id offers to copy it and carries the id to the menu; a stand-in id with no way to find the real one offers nothing", () => {
  const real = menuOf(sidebar(), { id: "0a1b2c3d-2222-4222-8333-444455556666", projectId: "a" });
  assert.equal(real.props.copyId, "0a1b2c3d-2222-4222-8333-444455556666");
  assert.ok(real.props.items.includes("copyId"));
  const bare = menuOf(sidebar({ live: [{ id: BARE, address: "t8z", agent: "claude", pid: 93840 }] }), { id: BARE, projectId: "a" });
  assert.equal(bare.props.copyId, undefined);
  assert.deepEqual(bare.props.items, menuItems([["pin", "markUnread", "priority", "park"], ["sessionSettings", "rename", "move"], ["finish"]]));
});

test("menu: an OpenCode session's id is looked up in its database by folder and start, then offered", async () => {
  H.terminals = [{ address: "t8z", foreground: { argv: ["opencode"], pid: 93840 } }];
  H.exec = (cmd, args) => {
    if (cmd === "env") return { code: 0, stdout: START_LINE, stderr: "" };
    if (cmd === "sqlite3") return { code: 0, stdout: JSON.stringify([{ name: "session", id: "ses_live", directory: "/h/a", updated: START_MS + 5000 }]), stderr: "" };
    return { code: 1, stdout: "", stderr: String(args) };
  };
  H.opened.length = 0;
  await sidebar({ live: [OPENCODE] }).menu({ id: BARE, projectId: "a" });
  assert.equal(H.opened[0].props.copyId, "ses_live");
  assert.ok(H.opened[0].props.items.includes("copyId"));
});

test("menu: an OpenCode beside another session in the same folder makes the folder's latest session ambiguous: no copy row", async () => {
  H.terminals = [{ address: "t8z", program: { key: "opencode" }, foreground: { argv: ["opencode"], pid: 93840, cwd: "/h/a" } },
    { address: "t90", parent: "t1", program: null, foreground: { name: "opencode.exe", argv: ["opencode"], pid: 9, cwd: "/h/a" } }];
  H.exec = (cmd) => {
    if (cmd === "env") return { code: 0, stdout: START_LINE, stderr: "" };
    if (cmd === "sqlite3") return { code: 0, stdout: JSON.stringify([{ name: "session", id: "ses_beside", directory: "/h/a", updated: START_MS + 5000 }]), stderr: "" };
    return { code: 1, stdout: "", stderr: "" };
  };
  H.opened.length = 0;
  await sidebar({ live: [OPENCODE] }).menu({ id: BARE, projectId: "a" });
  assert.equal(H.opened[0].props.copyId, undefined);
});

test("menu: an OpenCode started with --session names its id on the command line, no lookup", async () => {
  H.terminals = [{ address: "t8z", foreground: { argv: ["opencode", "--session", "ses_named"], pid: 93840 } }];
  H.opened.length = 0;
  await sidebar({ live: [OPENCODE] }).menu({ id: BARE, projectId: "a" });
  assert.equal(H.opened[0].props.copyId, "ses_named");
  assert.equal(H.execs.length, 0);
});

test("menu: a failed lookup still opens the menu, without the copy row", async () => {
  H.terminals = [{ address: "t8z", foreground: { argv: ["opencode"], pid: 93840 } }];
  H.exec = () => { throw new Error("no sqlite3"); };
  H.opened.length = 0;
  await sidebar({ live: [OPENCODE] }).menu({ id: BARE, projectId: "a" });
  assert.equal(H.opened[0].props.copyId, undefined);
  assert.ok(!H.opened[0].props.items.includes("copyId"));
});

test("menu: a Codex session the chat never bound gets its id from the rollout its process holds", async () => {
  const uuid = "019a6f2e-1c2d-7e3f-8a9b-0c1d2e3f4a5b";
  H.exec = (cmd) => (cmd === "sh" ? { code: 0, stdout: `/h/.codex/sessions/2026/11/16/rollout-2026-11-16T15-27-01-${uuid}.jsonl\n`, stderr: "" } : { code: 1, stdout: "", stderr: "" });
  H.opened.length = 0;
  await sidebar({ live: [{ id: BARE, address: "t8z", agent: "codex", pid: 93840 }] }).menu({ id: BARE, projectId: "a" });
  assert.equal(H.opened[0].props.copyId, uuid);
});

test("menu: a Pi session's id is the newest session file in its folder written since it started", async () => {
  const id = "01a1cf52-a174-75d3-b882-5ff95f8b56f5";
  H.terminals = [{ address: "t8z", foreground: { argv: ["pi"], pid: 93840 } }];
  H.exec = (cmd, args) => {
    if (cmd === "env") return { code: 0, stdout: START_LINE, stderr: "" };
    if (cmd === "sh" && args.at(-1) === "/h/.pi/agent/sessions/--h-a--") {
      return { code: 0, stdout: `${START_MS / 1000 - 60} /x/old_11111111-2222-4333-8444-555555555555.jsonl\n${START_MS / 1000 + 4} /x/2026_${id}.jsonl\n`, stderr: "" };
    }
    return { code: 1, stdout: "", stderr: "" };
  };
  H.opened.length = 0;
  await sidebar({ live: [{ ...OPENCODE, agent: "pi" }] }).menu({ id: BARE, projectId: "a" });
  assert.equal(H.opened[0].props.copyId, id);
});

test("menu: nothing without a config or an id", () => {
  assert.equal(menuOf(sidebar({ config: null }), { id: "s1" }), undefined);
  assert.equal(menuOf(sidebar(), {}), undefined);
  assert.equal(menuOf(sidebar(), null), undefined);
  assert.equal(menuOf(sidebar(), { id: "" }), undefined);
  assert.equal(H.opened.length, 0);
});

function sidebarWithRecordingActs(store) {
  const calls = [];
  const v = sidebar({ store });
  for (const name of ["startRename", "openChild", "closeChild", "closeShell", "openFinish", "openWorktrees", "publish", "flush"]) {
    v[name] = (...a) => { calls.push([name, ...a]); };
  }
  const cx = { notify() { calls.push(["notify"]); }, spawn(f) { calls.push(["spawn"]); return f(cx); }, sleep: async () => {} };
  return { v, calls, cx };
}
const BASE = { version: 1, records: { s1: { name: "S", projectId: "a" } } };
const PINNED = { version: 1, records: { s1: { name: "S", pinnedAt: 7 } } };
const SEEN = markSeen(BASE, "s1", 5);
const UNREAD = markUnread(SEEN, "s1", 9);
const A_STORE_CHANGE_PUBLISHED_DRAWN_WRITTEN = [["publish"], ["notify"], ["spawn"], ["flush"]];

test("menuAct: each name does exactly its one thing; New session, New project here and the Settings rows ask the keys copy (NEW_REQ, SETTINGS_REQ), as the + and the footer do, and the sidebar opens no window for them", async () => {
  const sess = { id: "s1", sessionId: "S" };
  const table = [
    [{ name: "rename", id: "s1" }, { calls: (cx) => [["startRename", "session", "s1", cx]] }],
    [{ name: "rename", id: "w", kind: "world" }, { calls: (cx) => [["startRename", "world", "w", cx]] }],
    [{ name: "pin", id: "s1" }, { calls: () => A_STORE_CHANGE_PUBLISHED_DRAWN_WRITTEN, store: pin(BASE, "s1", NOW), dirty: true }],
    [{ name: "unpin", id: "s1" }, { start: PINNED, calls: () => A_STORE_CHANGE_PUBLISHED_DRAWN_WRITTEN, store: unpin(PINNED, "s1"), dirty: true }],
    [{ name: "markUnread", id: "s1" }, { start: SEEN, calls: () => A_STORE_CHANGE_PUBLISHED_DRAWN_WRITTEN, store: markUnread(SEEN, "s1", NOW), dirty: true }],
    [{ name: "markRead", id: "s1" }, { start: UNREAD, calls: () => A_STORE_CHANGE_PUBLISHED_DRAWN_WRITTEN, store: markRead(UNREAD, "s1", NOW), dirty: true }],
    [{ name: "new", id: "a" }, { calls: () => [], shared: { "patchbay.new.request": { projectId: "a", at: NOW } } }],
    [{ name: "newProject", id: "w" }, { calls: () => [],
      shared: { "patchbay.new.request": { projectId: null, worldId: "w", create: true, at: NOW } } }],
    [{ name: "showChild", ...sess, id: "t9" }, { calls: () => [["openChild", "S", "t9"]] }],
    [{ name: "closeChild", ...sess, id: "t9" }, { calls: () => [["closeChild", "S", "t9"]] }],
    [{ name: "closeShell", id: "t3" }, { calls: () => [["closeShell", "t3"]] }],
    [{ name: "finish", id: "s1" }, { calls: () => [["openFinish", "s1"]] }],
    [{ name: "worktrees", id: "a" }, { calls: () => [["openWorktrees", "a"]] }],
    [{ name: "settingsWorld", id: "w" }, { calls: () => [], shared: { "patchbay.settings.request": { at: NOW, section: "worlds" } } }],
    [{ name: "settingsProject", id: "a" }, { calls: () => [], shared: { "patchbay.settings.request": { at: NOW, section: "worlds" } } }],
    [{ name: "move", id: "s1", projectId: "b" }, { calls: () => A_STORE_CHANGE_PUBLISHED_DRAWN_WRITTEN, store: moveTo(BASE, "s1", "b", NOW), dirty: true }],
    [{ name: "unknown", id: "s1" }, { calls: () => [] }],
    [{ name: "constructor", id: "s1" }, { calls: () => [] }],
    [{ id: "s1" }, { calls: () => [] }],
  ];
  for (const [a, want] of table) {
    resetHost({ home: "/h" });
    const start = want.start ?? BASE;
    const { v, calls, cx } = sidebarWithRecordingActs(start);
    v.menuAct(a, cx);
    await Promise.resolve();
    const seen = calls.map(([name, ...args]) => (name === "openBeside" ? [name, args[0], args[1], typeof args[2] === "function" ? "fn" : args[2]] : [name, ...args]));
    assert.deepEqual(seen, want.calls(cx), a.name);
    assert.deepEqual(H.shared, want.shared ?? {}, `${a.name}: what it shares`);
    assert.deepEqual(v.store, want.store ?? start, `${a.name}: the store`);
    assert.equal(v.dirty, want.dirty ?? false, `${a.name}: dirty`);
    assert.deepEqual(H.opened, [], `${a.name}: no window of its own`);
  }
});

test("menuAct move: a missing or empty projectId changes nothing and publishes nothing", () => {
  for (const a of [{ name: "move", id: "s1" }, { name: "move", id: "s1", projectId: "" }, { name: "move", id: "s1", projectId: 7 }]) {
    const { v, calls, cx } = sidebarWithRecordingActs(BASE);
    v.menuAct(a, cx);
    assert.deepEqual(calls, []);
    assert.equal(v.store, BASE);
    assert.equal(v.dirty, false);
  }
});


test("openFinish: a session whose folder (dir, else cwd) is under its project's worktreeRoots gets the checks, else only its tab closes; sharedTab when another live agent is in its tab, so only its terminal ends", () => {
  const config = parseConfig(JSON.stringify({ worlds: [{ id: "w", name: "W", projects: [{ id: "a", name: "A", folder: "/h/a", worktreeRoots: ["/wt"] }] }] }), "/h");
  const v = sidebar({ config, live: [{ id: "s1", address: "t1", tab: "tb1" }, { id: "s2", address: "t2", tab: "tb1" }, { id: "s3", address: "t3", tab: "tb3" }] });
  v.sessions = () => [
    { id: "s1", name: "S1", projectId: "a", dir: null, cwd: "/wt/one", state: "idle" },
    { id: "s3", name: "S3", projectId: "a", dir: "/h/a", cwd: "/wt/x", state: "idle" },
  ];
  v.openFinish("s1");
  v.openFinish("s3");
  v.openFinish("gone");
  assert.deepEqual(H.opened.map((o) => [o.props.role, o.props.dir, o.props.session.sharedTab, o.props.session.address]),
    [["finish", "/wt/one", true, "t1"], ["finish", null, false, "t3"]]);
});
