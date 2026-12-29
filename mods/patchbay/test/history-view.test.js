import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, reset, InputState } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";
import { t as translate } from "../lib/i18n.js";

const { historyView, historyRowHeight } = await import("../ui/history.js");
const tk = tokens(true);
const t = (k, p) => translate("ru", k, p);
const NOW = Date.UTC(2026, 10, 16, 12, 0, 0);
const HOUR = 3600000;
const H = new Proxy({}, { get: () => () => {} });
const PROGRAMS = [{ key: "claude", name: "Claude", icon: "icons/claude.svg" }];

const row = (over) => ({
  id: "c1", agent: "claude", path: "/logs/c1.jsonl", title: "ISBN not found", at: NOW - 2 * HOUR, cwd: "/w/patrons",
  projectId: "patrons", worldId: "work", hue: "blue", projectName: "patrons", task: "AB-2052", count: 43,
  hit: { before: "this MR ", match: "AB-2052", after: " does not fix it" }, lastWords: "the agent's last words",
  live: null, outside: false, ...over,
});
const preview = (over) => ({
  branch: "feature/AB-2052", folder: "/w/patrons/AB-2052", day: NOW - 26 * HOUR,
  first: { who: "you", at: NOW - 26 * HOUR, text: "how long will it take?" },
  last: [{ who: "agent", at: NOW - 25 * HOUR, text: "six hours" }], canResume: true, live: null, outside: false, ...over,
});
const model = (over) => ({
  lang: "ru", now: NOW, query: "AB-2052", input: InputState.new({}), scope: "all", project: { id: "patrons", name: "patrons" },
  rows: [row(), row({ id: "c2", title: "Estimate", hit: null, task: null, count: null })], picked: "c1", preview: preview(),
  state: "idle", scroll: null, programs: PROGRAMS, ...over,
});
const draw = (over) => { reset(); historyView(model(over), tk, t, H); };
function ownWeight(text) {
  const at = state.calls.findLastIndex((c) => c[0] === "child" && c[1] === text);
  const from = state.calls.slice(0, at).findLastIndex((c) => c[0] === "child");
  return state.calls.slice(from + 1, at).filter((c) => c[0] === "font_weight").at(-1)?.[1];
}
const childAt = (text) => state.calls.findIndex((c) => c[0] === "child" && c[1] === text);
function noteOnFolderLine(note) {
  const at = childAt(note);
  assert.ok(at > state.calls.findIndex((c) => c[0] === "id" && c[1] === "pb-history-go"), `${note}: below the buttons' line`);
  assert.ok(at < childAt("/w/patrons/AB-2052"), `${note}: before the folder path`);
  const own = state.calls.slice(state.calls.slice(0, at).findLastIndex((c) => c[0] === "child") + 1, at);
  assert.ok(own.some((c) => c[0] === "text_color" && c[1] === tk.color.fg2) && !own.some((c) => c[0] === "truncate"), `${note}: whole, in fg2`);
}
const notes = () => ["history.open", "history.outside", "history.noFolder"].filter((k) => state.texts.includes(t(k)));
const enabled = (id) => Boolean(state.clicks[id]);

test("a row has three lines: the name and the age; the project, the task and the count; the hit", () => {
  draw({ rows: [row()] });
  for (const text of ["ISBN not found", "2 ч", "patrons", "AB-2052", t("history.messages", { n: 43 }), "this MR ", " does not fix it"]) {
    assert.ok(state.texts.includes(text), text);
  }
  assert.ok(state.ids.includes("pb-history-row-c1"));
});

test("the project chip is drawn only in the all-projects scope", () => {
  draw({ rows: [row({ task: null })], scope: "all" });
  assert.ok(state.texts.includes("patrons"));
  draw({ rows: [row({ task: null, projectName: "chip-name" })], scope: "one", project: { id: "patrons", name: "scope-name" } });
  assert.ok(!state.texts.includes("chip-name"));
});

test("without a query the third line is the agent's last words and the group is «Недавние»", () => {
  draw({ query: "", rows: [row()] });
  assert.ok(state.texts.includes("the agent's last words"));
  assert.ok(!state.texts.includes("this MR "));
  assert.ok(state.texts.includes(t("history.recent")) && !state.texts.includes(t("history.found")));
});

test("a row matched by its name, branch or task only shows the last words with no bold part while a query is typed", () => {
  draw({ rows: [row({ id: "c2", hit: null })], picked: "none" });
  assert.ok(state.texts.includes("the agent's last words"));
  assert.equal(ownWeight("the agent's last words"), undefined);
  assert.ok(state.texts.includes(t("history.found")));
});

test("the matched word is the only bold part of the hit line", () => {
  draw({ rows: [row()], picked: "none" });
  assert.equal(ownWeight("AB-2052"), 600);
  assert.equal(ownWeight("this MR "), undefined);
  assert.equal(ownWeight(" does not fix it"), undefined);
});

test("a live conversation offers «Перейти» and no «Продолжить» or «В worktree…»", () => {
  const live = { tab: "t1", state: "waiting" };
  draw({ rows: [row({ live })], preview: preview({ live, canResume: false }) });
  assert.ok(state.texts.includes(t("history.jump")) && enabled("pb-history-go"));
  assert.ok(!state.texts.includes(t("history.resume")) && !state.ids.includes("pb-history-wt"));
  noteOnFolderLine(t("history.open"));
  assert.deepEqual(notes(), ["history.open"]);
});

test("a gone folder disables «Продолжить», keeps the other two and says the folder is gone", () => {
  draw({ preview: preview({ canResume: false }) });
  assert.ok(state.texts.includes(t("history.resume")) && !enabled("pb-history-go"));
  assert.ok(enabled("pb-history-wt") && enabled("pb-history-id"));
  noteOnFolderLine(t("history.noFolder"));
  assert.deepEqual(notes(), ["history.noFolder"]);
});

test("an outside conversation says so and keeps all three buttons enabled", () => {
  draw({ rows: [row({ outside: true })], preview: preview({ outside: true }) });
  noteOnFolderLine(t("history.outside"));
  assert.deepEqual(notes(), ["history.outside"]);
  assert.ok(enabled("pb-history-go") && enabled("pb-history-wt") && enabled("pb-history-id"));
});

test("no project in focus: no scope switch", () => {
  draw({ project: null });
  assert.ok(!state.ids.includes("pb-history-scope"));
  draw({});
  assert.ok(state.ids.includes("pb-history-scope") && state.texts.includes(t("history.all")));
});

test("while older conversations wait to be read the count carries a plus; with all of them read it is the bare number", () => {
  draw({ more: true });
  assert.ok(state.texts.includes("2+") && !state.texts.includes("2"));
  draw({ more: false });
  assert.ok(state.texts.includes("2") && !state.texts.includes("2+"));
});

test("the list reports the end of the rows it drew, and its block listens to the wheel", () => {
  const seen = [];
  reset();
  historyView(model(), tk, t, new Proxy({}, { get: (_o, k) => (k === "seen" ? (end) => seen.push(end) : () => {}) }));
  assert.deepEqual(seen, [2]);
  assert.ok(state.calls.some((c) => c[0] === "on_scroll_wheel"));
});

test("searching with no rows shows only that it searches, not «nothing found» under it", () => {
  draw({ rows: [], picked: null, preview: null, state: "searching" });
  assert.ok(state.texts.includes(t("history.searching")));
  assert.ok(!state.texts.includes(t("history.nothing", { q: "AB-2052" })));
});

test("nothing found: one quiet line with the query; searching: «ищу…» in place of the count", () => {
  draw({ rows: [], picked: null, preview: null });
  assert.ok(state.texts.includes(t("history.nothing", { q: "AB-2052" })));
  assert.ok(!state.ids.some((id) => id.startsWith("pb-history-row-")) && !state.ids.includes("pb-history-go"));
  draw({ state: "searching" });
  assert.ok(state.texts.includes(t("history.searching")) && !state.texts.includes("2"));
  draw({});
  assert.ok(state.texts.includes("2") && !state.texts.includes(t("history.searching")));
});

test("a failed search with no rows shows only the failed note, not «nothing found» under it", () => {
  draw({ rows: [], picked: null, preview: null, state: "failed" });
  assert.ok(state.texts.includes(t("history.failed")));
  assert.ok(!state.texts.includes(t("history.nothing", { q: "AB-2052" })));
});

test("every row of the list has the same height", () => {
  draw({});
  const heights = state.calls.flatMap((c, i) => (c[0] === "id" && String(c[1]).startsWith("pb-history-row-")
    ? [state.calls.slice(i).find((x) => x[0] === "h")[1]] : []));
  assert.equal(heights.length, 2);
  assert.deepEqual(heights, [historyRowHeight(tk), historyRowHeight(tk)]);
  assert.equal(historyRowHeight(tk), tk.size.row2 + 18);
});

test("the preview names the branch, or the folder's last segment when there is no branch", () => {
  draw({});
  assert.ok(state.texts.includes("feature/AB-2052") && state.svgs.some((p) => p.endsWith("/branch.svg")));
  draw({ preview: preview({ branch: null }) });
  assert.ok(state.texts.includes("AB-2052") && state.svgs.some((p) => p.endsWith("/folder.svg")));
});

test("one note at most: a live conversation also open outside says only that the session is open; no note, just the path", () => {
  const live = { tab: "t1", state: "idle" };
  draw({ rows: [row({ live, outside: true })], preview: preview({ live, outside: true, canResume: false }) });
  assert.deepEqual(notes(), ["history.open"]);
  draw({});
  assert.deepEqual(notes(), []);
  assert.ok(state.texts.includes("/w/patrons/AB-2052") && !state.texts.includes(t("sep").trim()));
});

test("a copied id turns the copy button's label into the copied note; otherwise it reads Copy ID", () => {
  draw({ preview: preview({ copied: true }) });
  assert.ok(state.texts.includes(t("history.copied")) && !state.texts.includes(t("history.copyId")));
  draw({});
  assert.ok(state.texts.includes(t("history.copyId")) && !state.texts.includes(t("history.copied")));
});

test("the root is the pb_history key context with the find and escape actions, and tracks the window's handle when it has one", () => {
  const handle = { focus() {} };
  draw({ handle });
  assert.ok(state.calls.some((c) => c[0] === "key_context" && c[1] === "pb_history"));
  assert.deepEqual(Object.keys(state.actions).sort(), ["pb_history_escape", "pb_history_find"]);
  assert.equal(state.calls.filter((c) => c[0] === "track_focus" && c[1] === handle).length, 1);
  draw({});
  assert.equal(state.calls.filter((c) => c[0] === "track_focus").length, 0);
});

test("the preview of a conversation whose first message is unknown has no «Первое сообщение» group, only the latest turns", () => {
  draw({ preview: preview() });
  assert.ok(state.texts.includes(t("history.first")) && state.texts.includes("how long will it take?"));
  draw({ preview: preview({ first: null }) });
  assert.ok(!state.texts.includes(t("history.first")));
  assert.ok(state.texts.includes(t("history.latest")) && state.texts.includes("six hours"));
});

function chipOf(text) {
  const at = state.calls.findLastIndex((c) => c[0] === "child" && c[1] === text);
  const own = state.calls.slice(state.calls.slice(0, at).findLastIndex((c) => c[0] === "child") + 1, at);
  const chipStart = state.calls.slice(0, at).findLastIndex((c) => c[0] === "h" && c[1] === 16);
  const chip = state.calls.slice(chipStart, at);
  return { color: own.filter((c) => c[0] === "text_color").at(-1)?.[1], fill: chip.filter((c) => c[0] === "bg").at(-1)?.[1] };
}

test("in all projects a row of no known project carries the neutral «Другое» chip; a project without a world colour, its name on the neutral chip", () => {
  draw({ rows: [row({ projectId: null, worldId: null, hue: null, projectName: null, task: null })], picked: "none" });
  assert.ok(state.texts.includes(t("sidebar.other")));
  assert.deepEqual(chipOf(t("sidebar.other")), { color: tk.color.fg2, fill: tk.color.raise });
  draw({ rows: [row({ hue: null, projectName: "no-hue", task: null })], picked: "none" });
  assert.deepEqual(chipOf("no-hue"), { color: tk.color.fg2, fill: tk.color.raise });
  draw({ rows: [row({ projectId: null, worldId: null, hue: null, projectName: null, task: null })], scope: "one", picked: "none" });
  assert.ok(!state.texts.includes(t("sidebar.other")));
});
