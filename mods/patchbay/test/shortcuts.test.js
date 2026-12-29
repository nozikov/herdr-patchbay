import { test } from "node:test";
import assert from "node:assert/strict";
import { shortcutGroups, formatKeys } from "../lib/shortcuts.js";

const B = (section, keys, action) => ({ section, keys, action });
const GLOBAL = [
  B("global", "cmd-t", "tab.new"), B("global", "cmd-]", "agent.next"), B("global", "cmd-b", "layout.toggle:sidebar"),
  B("global", "cmd-shift-l", "layout.switch"), B("global", "cmd-,", "app.settings"),
  ...Array.from({ length: 9 }, (_, i) => B("global", `cmd-${i + 1}`, `tab.select:${i + 1}`)),
];
const PATCHBAY = [
  B("layout:patchbay", "cmd-shift-f", "patchbay.find"), B("layout:patchbay", "cmd-k", "patchbay.jump"), B("layout:patchbay", "cmd-e", "patchbay.next"), B("layout:patchbay", "cmd-[", "patchbay.back"), B("layout:patchbay", "cmd-]", "patchbay.forward"),
  B("layout:patchbay", "cmd-t", "patchbay.new-now"), B("layout:patchbay", "cmd-n", "patchbay.new"),
  B("layout:patchbay", "cmd-w", "tab.settle"), B("layout:patchbay", "cmd-j", "patchbay.view"),
  B("layout:patchbay", "cmd-,", "patchbay.settings"), B("layout:patchbay", "cmd-shift-k", "patchbay.tasks"), B("layout:patchbay", "cmd-shift-j", "patchbay.sessions"),
  B("layout:patchbay", "cmd-.", "patchbay.side"), B("layout:patchbay", "cmd-shift-.", "patchbay.side-new"), B("layout:patchbay", "cmd-i", "patchbay.ideas"),
  B("layout:patchbay", "cmd-g", "patchbay.git"), B("layout:patchbay", "cmd-shift-h", "patchbay.history"), B("layout:patchbay", "cmd-shift-a", "patchbay.theme"),
  B("layout:patchbay", "cmd-shift-u", "patchbay-ports.open"),
];
const keysOf = (groups) => Object.fromEntries(groups.flatMap((g) => g.rows.map((r) => [r.id, r.keys])));

test("keys as glyphs: modifiers in their order, the key in capitals; a sequence; a dash key", () => {
  assert.equal(formatKeys("cmd-k"), "⌘ K");
  assert.equal(formatKeys("cmd-shift-l"), "⌘ ⇧ L");
  assert.equal(formatKeys("ctrl-alt-]"), "⌃ ⌥ ]");
  assert.equal(formatKeys("cmd--"), "⌘ -");
  assert.equal(formatKeys("escape"), "Esc");
  assert.equal(formatKeys("shift-f2"), "⇧ F2");
  assert.equal(formatKeys("cmd-k cmd-s"), "⌘ K, ⌘ S");
  assert.equal(formatKeys("cmd-enter"), "⌘ ↵");
});

test("the groups and rows of the design, Patchbay's keys first", () => {
  const groups = shortcutGroups([...GLOBAL, ...PATCHBAY]);
  assert.deepEqual(groups.map((g) => [g.id, g.rows.map((r) => r.id)]), [
    ["navigation", ["find", "jump", "next", "back", "forward", "tabs", "sidebar"]],
    ["session", ["newNow", "new", "settle", "view", "side", "sideNew"]],
    ["app", ["tasks", "sessions", "ideas", "git", "history", "ports", "settings", "theme", "layout"]],
    ["code", ["codeDeclaration", "codeUsages", "codeBack", "codeForward", "codeNextChange", "codePrevChange"]],
  ]);
  assert.deepEqual(keysOf(groups), { find: "⌘ ⇧ F", jump: "⌘ K", next: "⌘ E", back: "⌘ [", forward: "⌘ ]", tabs: "⌘ 1…9", sidebar: "⌘ B", newNow: "⌘ T", new: "⌘ N",
    settle: "⌘ W", view: "⌘ J", side: "⌘ .", sideNew: "⌘ ⇧ .", tasks: "⌘ ⇧ K", sessions: "⌘ ⇧ J", ideas: "⌘ I", git: "⌘ G", history: "⌘ ⇧ H", ports: "⌘ ⇧ U", settings: "⌘ ,", theme: "⌘ ⇧ A", layout: "⌘ ⇧ L",
    codeDeclaration: "⌥ ⌘ B", codeUsages: "⌥ ⌘ U", codeBack: "⌃ -", codeForward: "⌃ ⇧ -",
    codeNextChange: "⌃ ⌥ ⇧ ↓", codePrevChange: "⌃ ⌥ ⇧ ↑" });
});

test("in the patchbay layout its own section wins: a global key Patchbay's section takes over is not what that key does there, so it is not shown for its global action; an unbound one: null", () => {
  const groups = shortcutGroups([...GLOBAL, B("global", "cmd-k", "layout.switch"), B("layout:patchbay", "cmd-k", "patchbay.jump")]
    .filter((b) => b.action !== "layout.switch" || b.keys === "cmd-k"));
  const k = keysOf(groups);
  assert.equal(k.jump, "⌘ K");
  assert.equal(k.layout, null, "cmd-k is Patchbay's in its layout");
  assert.equal(k.newNow, null);
});

test("tabs: 1…9 only when all nine share the modifiers; else the first one there", () => {
  const some = GLOBAL.filter((b) => b.action !== "tab.select:5");
  assert.equal(keysOf(shortcutGroups(some)).tabs, "⌘ 1");
  assert.equal(keysOf(shortcutGroups([])).tabs, null);
  assert.equal(keysOf(shortcutGroups(null)).jump, null);
});

test("the shortcuts page lists the history key in the app group", () => {
  const app = shortcutGroups(PATCHBAY).find((g) => g.id === "app");
  assert.deepEqual(app.rows.find((r) => r.id === "history"), { id: "history", keys: "⌘ ⇧ H" });
  assert.equal(shortcutGroups([]).find((g) => g.id === "app").rows.find((r) => r.id === "history").keys, null);
});

test("the shortcuts page lists ⌘⇧F first in navigation as Search everywhere, and ⌘K as Search: sessions", async () => {
  const { t } = await import("../lib/i18n.js");
  const nav = shortcutGroups(PATCHBAY)[0];
  assert.deepEqual([nav.rows[0].id, nav.rows[0].keys], ["find", "⌘ ⇧ F"]);
  assert.equal(t("ru", "settings.keys.find"), "Поиск везде");
  assert.equal(t("en", "settings.keys.find"), "Search everywhere");
  assert.equal(t("ru", "settings.keys.jump"), "Поиск: сессии");
  assert.equal(t("en", "settings.keys.jump"), "Search: sessions");
});
