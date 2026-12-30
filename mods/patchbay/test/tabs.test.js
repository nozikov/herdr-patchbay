import { test } from "node:test";
import assert from "node:assert/strict";
import { parseConfig } from "../lib/config.js";
import { tabsShare, tabsUi } from "../lib/tabs.js";
import { tokens } from "../lib/tokens.js";
import en from "../lib/locales/en.js";

const ch = (hue) => `#h${hue}`;

const CFG = parseConfig(JSON.stringify({ version: 1, worlds: [
  { id: "sh", name: "Ashdown", hue: 305, projects: [
    { id: "patrons", name: "patrons", type: "code-work", folder: "~/IdeaProjects/Ashdown/patrons-OPC" } ] } ] }), "/Users/a");

const S = (id, tab, state, extra = {}) => ({ id, name: `n-${id}`, tab, state, worldId: "sh", lastAt: 1, ...extra });

test("one entry per tab: session name, state and the world's hue", () => {
  assert.deepEqual(tabsShare([S("a", "t1", "working")], CFG, ch), { t1: { name: "n-a", state: "working", glyph: null, hue: 305, ch: "#h305", project: null } });
});

test("sessions without a tab are left out; Other gets a null hue and a null channel colour", () => {
  assert.deepEqual(tabsShare([S("a", null, "working"), S("b", "t2", "idle", { worldId: null })], CFG, ch),
    { t2: { name: "n-b", state: "idle", glyph: null, hue: null, ch: null, project: null } });
});

test("several sessions in one tab: the most urgent one names it", () => {
  const out = tabsShare([S("a", "t1", "idle"), S("b", "t1", "waiting"), S("c", "t1", "working")], CFG, ch);
  assert.deepEqual(out.t1, { name: "n-b", state: "waiting", glyph: null, hue: 305, ch: "#h305", project: null });
});

test("a session's project name rides along, for the notifications' cards", () => {
  assert.equal(tabsShare([S("a", "t1", "waiting", { projectId: "patrons" })], CFG, ch).t1.project, "patrons");
});

test("same urgency: the first one (most recent, as sessions come sorted) wins", () => {
  const out = tabsShare([S("a", "t1", "working"), S("b", "t1", "working")], CFG, ch);
  assert.equal(out.t1.name, "n-a");
});

test("tabsShare keys the tabs in tab id order, so equal input gives an equal JSON whatever the sessions' order", () => {
  const a = JSON.stringify(tabsShare([S("a", "t1", "idle"), S("b", "t2", "done")], CFG, ch));
  const b = JSON.stringify(tabsShare([S("b", "t2", "done"), S("a", "t1", "idle")], CFG, ch));
  assert.equal(a, b);
  assert.deepEqual(Object.keys(tabsShare([S("b", "t2", "done"), S("a", "t1", "idle")], CFG, ch)), ["t1", "t2"]);
});

test("ui for the tab bar: palette, sizes and labels in the configured language; every chat.*, view.* and files.* key goes to its mod as text.chat, text.view and text.fileView, without the prefix", () => {
  const ui = tabsUi(tokens(true), true, "en");
  assert.equal(ui.dark, true); assert.equal(ui.lang, "en");
  assert.equal(ui.color.side, "#2b2d30"); assert.equal(ui.size.icon, 16);
  const { chat, view, fileView, ...bar } = ui.text;
  assert.deepEqual(bar, { terminal: "Terminal", files: "Files", changes: "Changes", zoomed: "{name} Z",
    here: "This computer", machineAdd: "Add machine", machineManage: "Manage machines",
    git: "Git", tasks: "Tasks", ideas: "Ideas", history: "History", settings: "Settings", keys: { git: "⌘G", tasks: "⌘⇧K", ideas: "⌘I", history: "⌘⇧H" } });
  assert.equal(chat.none, "No agent in this tab");
  assert.equal(chat["sum.worked"], "Worked");
  assert.equal(view.terminal, "Terminal"); assert.equal(view.chat, "Chat");
  assert.equal(tabsUi(tokens(true), true, "ru").text.view.chat, "Чат");
  assert.equal(fileView.noFolder, "No folder");
  const keysOf = (prefix) => Object.keys(en).filter((k) => k.startsWith(prefix)).map((k) => k.slice(prefix.length)).sort();
  assert.deepEqual([Object.keys(chat).sort(), Object.keys(view).sort(), Object.keys(fileView).sort()], [keysOf("chat."), keysOf("view."), keysOf("files.")]);
  assert.deepEqual(Object.entries(chat).filter(([k, v]) => v !== en[`chat.${k}`]), []);
  assert.equal(tabsUi(tokens(true), true, "ru").text.fileView.title, "Файлы");
  assert.equal(tabsUi(tokens(false), false, "ru").color.side, "#f2f0e7");
});

test("tabsUi publishes tint.pad, the pad under a working agent's glyph", () => {
  for (const dark of [true, false]) {
    const tk = tokens(dark);
    assert.equal(tabsUi(tk, dark, "en").tint.pad, tk.tint.pad);
  }
});

test("tabsUi publishes dark, lang, density, color, size, font, board, notices, tint, text and the worlds' projects with their folders", () => {
  assert.deepEqual(Object.keys(tabsUi(tokens(true), true, "en")).sort(), ["board", "color", "dark", "density", "font", "lang", "links", "notices", "size", "text", "tint", "worlds"]);
  assert.deepEqual(tabsUi(tokens(true), true, "en").notices, { keep: 10, merge: true });
  assert.deepEqual(tabsUi(tokens(true), true, "en", { notices: { keep: 0, merge: false } }).notices, { keep: 0, merge: false });
  assert.deepEqual(tabsUi(tokens(true), true, "en").links, ["safari", "dia", "chrome"]);
  assert.deepEqual(tabsUi(tokens(true), true, "en", { chat: { linkBrowsers: [] } }).links, []);
  const config = { worlds: [{ id: "w", hue: 250, projects: [{ id: "p", name: "", folder: "/c/p", repos: ["/c/q"], worktreeRoots: [], color: "x" }] }] };
  assert.deepEqual(tabsUi(tokens(true), true, "en", config).worlds,
    [{ id: "w", hue: 250, projects: [{ id: "p", name: "p", folder: "/c/p", repos: ["/c/q"], worktreeRoots: [] }] }]);
});

test("the bar's sizes follow the row density", () => {
  assert.equal(tabsUi(tokens(true, "compact"), true, "en").size.row, 26);
  assert.equal(tabsUi(tokens(true, "compact"), true, "en").density, "compact");
  assert.equal(tabsUi(tokens(true), true, "en").density, "normal");
});

test("tabsUi carries plain-string tints (no halo function: the value is serialised)", () => {
  const ui = tabsUi(tokens(false), false, "en");
  assert.deepEqual(ui.tint, { wait: "#b5333324", run: "#a8650a24", pad: "#a8650a4d", add: `${tokens(false).color.done}24`, del: "#b5333324", found: "#a8650a4d", foundNow: "#a8650a99", ringWait: "#e8001c", ringDone: "#00a344" });
  assert.deepEqual(JSON.parse(JSON.stringify(ui.tint)), ui.tint);
});

test("tabPlaces: a project's main folder (its name), each worktree on its own (labelled by its path under the worktrees root, not the log's branch, which can be out of date), a folder without a project, shells too; a folder inside a worktree (a shell in a subfolder, an agent gone deeper) is that worktree", async () => {
  const { tabPlaces, placeOf } = await import("../lib/tabs.js");
  const cfg = parseConfig(JSON.stringify({ version: 1, worlds: [{ id: "fw", name: "Eastley", projects: [
    { id: "be", name: "backend", type: "code-product", folder: "/p/be", worktreeRoots: ["/wt/be"] }] }] }), "/Users/a");
  const s = (tab, cwd, extra = {}) => ({ id: tab, tab, cwd, projectId: "be", branch: null, ...extra });
  const out = tabPlaces([s("t1", "/p/be"), s("t2", "/p/be/src"), s("t3", "/wt/be/feature/x", { branch: "main" }),
    s("t4", "/wt/be/452"), s("t5", "/tmp/y", { projectId: null }), s(null, "/p/be")],
  [{ tab: "t6", cwd: "/wt/be/feature/x/src", projectId: "be" }, { tab: "t1", cwd: "/elsewhere", projectId: null }, { tab: "t7", cwd: null, projectId: null }], cfg);
  assert.deepEqual(out, {
    t1: { key: "p:be", label: "backend", wt: false }, t2: { key: "p:be", label: "backend", wt: false },
    t3: { key: "w:/wt/be/feature/x", label: "feature/x", wt: true }, t4: { key: "w:/wt/be/452", label: "452", wt: true },
    t5: { key: "d:/tmp/y", label: "y", wt: false }, t6: { key: "w:/wt/be/feature/x", label: "feature/x", wt: true } });
  assert.equal(placeOf(cfg, "gone", null), null);
});

test("tabPlaces: a session's dir before its cwd, a shell's cwd only, the first row with a place names its tab (a row without one leaves it to the next); captured before the split", async () => {
  const { tabPlaces } = await import("../lib/tabs.js");
  const cfg = parseConfig(JSON.stringify({ version: 1, worlds: [{ id: "fw", name: "Eastley", projects: [
    { id: "be", name: "backend", type: "code-product", folder: "/p/be", worktreeRoots: ["/wt/be"] }] }] }), "/Users/a");
  const out = tabPlaces([null, { tab: "t1", projectId: "be", dir: "/wt/be/a", cwd: "/p/be" }, { tab: "t1", projectId: null, cwd: "/z" }, { tab: "t2" }],
    [{ tab: "t3", projectId: "be", dir: "/wt/be/a", cwd: "/q/r" }, { tab: "t2", cwd: "/s" }, { tab: "t4", projectId: "be", cwd: "/wt/be/a/b" }, null], cfg);
  assert.deepEqual(out, {
    t1: { key: "w:/wt/be/a", label: "a", wt: true }, t2: { key: "d:/s", label: "s", wt: false },
    t3: { key: "p:be", label: "backend", wt: false }, t4: { key: "w:/wt/be/a", label: "a", wt: true } });
  assert.deepEqual(tabPlaces(undefined, undefined, cfg), {});
});

test("tabPlaces: worktree folders nested in each other are all named by the outermost one", async () => {
  const { tabPlaces } = await import("../lib/tabs.js");
  const cfg = parseConfig(JSON.stringify({ version: 1, worlds: [{ id: "fw", name: "Eastley", projects: [
    { id: "be", name: "backend", type: "code-product", folder: "/p/be", worktreeRoots: ["/wt/be"] }] }] }), "/Users/a");
  const row = (tab, cwd) => ({ tab, cwd, projectId: "be" });
  const out = tabPlaces([row("t1", "/wt/be/a/b/c"), row("t2", "/wt/be/a/b"), row("t3", "/wt/be/a")], [], cfg);
  const a = { key: "w:/wt/be/a", label: "a", wt: true };
  assert.deepEqual(out, { t1: a, t2: a, t3: a });
});

test("tabPlaces: a code tab opened with a worktree root gets that worktree's place, as a session there", async () => {
  const { tabPlaces } = await import("../lib/tabs.js");
  const cfg = parseConfig(JSON.stringify({ version: 1, worlds: [{ id: "fw", name: "Eastley", projects: [
    { id: "be", name: "backend", type: "code-product", folder: "/p/be", worktreeRoots: ["/wt/be"] }] }] }), "/Users/a");
  const session = { id: "s", tab: "t1", cwd: "/wt/be/feature/x", projectId: "be" };
  const code = { tab: "code", cwd: "/wt/be/feature/x", projectId: "be" };
  const out = tabPlaces([session], [code], cfg);
  assert.deepEqual(out.code, out.t1);
  assert.deepEqual(out.code, { key: "w:/wt/be/feature/x", label: "feature/x", wt: true });
});

test("what the agent asked (waiting) or told (otherwise) rides along as one plain line, for the notifications' cards", () => {
  const out = tabsShare([S("a", "t1", "waiting", { question: "**Закоммитить** изменения?\n\n- да" }), S("b", "t2", "done", { outcome: "Готово: `тесты` зелёные" })], CFG, ch);
  assert.equal(out.t1.ask, "Закоммитить изменения? да");
  assert.equal(out.t1.told, undefined);
  assert.equal(out.t2.told, "Готово: тесты зелёные");
  assert.equal(out.t2.ask, undefined);
  assert.equal(tabsShare([S("c", "t3", "waiting", { command: "rm -rf build" })], CFG, ch).t3.ask, "rm -rf build");
  assert.equal(tabsShare([S("d", "t4", "done", { outcome: "x".repeat(500) })], CFG, ch).t4.told.length, 240);
});

test("a tab whose session has a question on the owner's list says which one, also while the session still works", () => {
  const out = tabsShare([S("a", "t1", "working", { asked: { key: "fw/q1/5", text: "CSV or JSON?" } })], CFG, ch);
  assert.deepEqual(out.t1.asked, { key: "fw/q1/5", text: "CSV or JSON?" });
});
