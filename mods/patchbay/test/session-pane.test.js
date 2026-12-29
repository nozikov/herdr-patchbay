import "./stubs/hooks.mjs";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { state, reset, H, resetHost } from "./stubs/ui.mjs";
import { t } from "../lib/i18n.js";
import { sessionCards } from "../lib/parked.js";
import { parseConfig } from "../lib/config.js";

const { default: Patchbay } = await import("../main.js");
const { PARK_REQ } = await import("../roles/shared.js");

const NOW = Date.now();
const H1 = 3600000;
const WORLDS = [{ id: "sh", name: "Ashdown", hue: 305, projects: [{ id: "patrons", name: "patrons", folder: "/w/patrons" }] }];
const CONFIG = { language: "en", worlds: WORLDS, trackers: { jira: { url: "https://jira.x" } } };
const SNAP = { version: 1, at: NOW - 60000, sources: { jira: { at: NOW, error: null, connected: true, okAt: NOW - 60000 } },
  issues: [{ source: "jira", key: "AB-1", title: "Dalford statements", status: "In Progress", type: "Task", updatedAt: NOW - H1, url: "https://jira.x/i" }],
  mrs: [], remotes: { at: NOW, map: {}, key: "" }, seen: { at: null, mrs: {}, issues: [] }, epics: {} };
const PARKED = { at: NOW - 2 * H1, reason: "waiting for the backend team" };
const LIVE = [
  { id: "s1", tab: "tab1", name: "Ask about limits", state: "waiting", projectId: "patrons", worldId: "sh", lastAt: NOW - H1, said: "Commit it?" },
  { id: "s3", tab: "tab3", name: "Parked on backend", state: "idle", projectId: "patrons", worldId: "sh", task: "AB-1", branch: "feature/AB-1",
    parked: PARKED, said: "Waiting for the format", notes: [{ at: NOW - H1, text: "Wrote to Alice" }], lastAt: NOW - 3 * H1 },
];
const cardsOf = (live) => sessionCards(live, parseConfig(JSON.stringify(CONFIG), "/h"), (k, p) => t("en", k, p));

const dir = mkdtempSync(join(tmpdir(), "pb-spane-"));
after(() => rmSync(dir, { recursive: true }));
const DATA = join(dir, "data", "patchbay");
let spawned = [];
const mkcx = () => ({ spawn: (f) => { const p = f(mkcx()); spawned.push(p); return p; }, timer: { every() {}, after() {} },
  focus_handle: () => ({ focus() {}, release() { return true; } }), notify() {}, sleep: async () => {}, stop_propagation() {} });
async function settle() { while (spawned.length) { const now = spawned; spawned = []; await Promise.all(now); } }

beforeEach(() => {
  rmSync(join(dir, "data"), { recursive: true, force: true });
  mkdirSync(DATA, { recursive: true });
  writeFileSync(join(DATA, "config.json"), JSON.stringify(CONFIG));
  writeFileSync(join(DATA, "tasks.json"), JSON.stringify(SNAP));
  resetHost({ appHome: dir, home: "/h", props: { role: "tasks", lang: "en", dark: true, overlay: "ov1" },
    shared: { "patchbay.sessions.board": { boot: Date.now(), cards: cardsOf(LIVE) } } });
});

const DETAIL = { body: "Reconcile the **statements** daily", comments: [], status: "In Progress", updatedAt: NOW, error: null };

let ticks = [];
async function openWindow(detail = DETAIL) {
  const v = new Patchbay();
  ticks = [];
  v.init({}, { ...mkcx(), timer: { every: (_ms, f) => ticks.push(f), after() {} } });
  v.asked = [];
  v.tasksDetailFn = async (target) => { v.asked.push(target.key); return typeof detail === "function" ? detail(target) : detail; };
  await settle();
  redraw(v);
  state.clicks["pb-tasks-view-sessions"]({}, mkcx());
  redraw(v);
  return v;
}
function redraw(v) { reset(); v.render(); }
async function openPane(v, id) {
  state.clicks[`pb-sessions-card-${id}`]({}, mkcx());
  await settle();
  redraw(v);
}
const paneShown = () => state.ids.includes("pb-session-pane");
const markdownTexts = () => state.markdown.map((x) => x.text);
const republish = (live) => { H.shared["patchbay.sessions.board"] = { boot: Date.now(), cards: cardsOf(live) }; };

test("a card click opens its pane, drawn picked; the same card again closes it; Escape closes it before the window", async () => {
  const v = await openWindow();
  assert.ok(!paneShown());
  await openPane(v, "s3");
  assert.ok(paneShown());
  assert.equal(v.sessionPaneModel("en", NOW).id, "s3");
  assert.ok(state.texts.includes("Parked on backend"));
  await openPane(v, "s3");
  assert.ok(!paneShown(), "the same card closes it");
  await openPane(v, "s3");
  v.tasksFindEscape(mkcx());
  redraw(v);
  assert.ok(!paneShown(), "Escape closes the pane");
  assert.deepEqual(H.closed, [], "the window stays");
});

test("a blocked session's pane: the reason block with Unblock, the task's text from the tracker, the last reply, the notes; no Block in the foot", async () => {
  const v = await openWindow();
  await openPane(v, "s3");
  assert.deepEqual(v.asked, ["AB-1"], "the task is read once by its key");
  assert.ok(state.texts.includes(PARKED.reason));
  assert.ok(state.ids.includes("pb-session-unpark"));
  assert.ok(!state.ids.includes("pb-session-park"));
  assert.deepEqual(markdownTexts(), [DETAIL.body], "the last reply starts folded");
  assert.ok(state.ids.includes("pb-session-said"));
  assert.ok(state.texts.includes("Dalford statements"), "the task's title from the tasks snapshot");
  assert.ok(state.texts.includes("Wrote to Alice"));
  assert.ok(state.texts.includes("feature/AB-1"));
});

test("while the task is read the section says so; an error from the tracker leaves the section out", async () => {
  let done;
  const v = await openWindow(() => new Promise((r) => { done = r; }));
  state.clicks["pb-sessions-card-s3"]({}, mkcx());
  redraw(v);
  assert.ok(state.texts.includes(t("en", "task.loading")));
  assert.ok(state.texts.includes(t("en", "session.about.task")));
  done({ body: "", comments: [], status: "", updatedAt: 0, error: "not connected" });
  await settle();
  redraw(v);
  assert.ok(!state.texts.includes(t("en", "task.loading")));
  assert.ok(!state.texts.includes(t("en", "session.about.task")), "no section on an error");
  assert.deepEqual(markdownTexts(), []);
  assert.ok(state.texts.includes(t("en", "session.said")));
});

test("a session without a task reads nothing and draws no about section; an unblocked one has Block in the foot and no reason block", async () => {
  const v = await openWindow();
  await openPane(v, "s1");
  assert.deepEqual(v.asked, []);
  assert.ok(!state.texts.includes(t("en", "session.about.task")));
  assert.ok(state.ids.includes("pb-session-park"));
  assert.ok(!state.ids.includes("pb-session-unpark"));
  assert.ok(!state.texts.includes(t("en", "session.parked")));
});

test("Unblock publishes one unpark request for the pane's session", async () => {
  const v = await openWindow();
  await openPane(v, "s3");
  state.clicks["pb-session-unpark"]({}, mkcx());
  const req = H.shared[PARK_REQ];
  assert.deepEqual([req.id, req.kind], ["s3", "unpark"]);
  assert.equal(typeof req.at, "number");
});

test("Add and Enter in the note field publish the trimmed note and clear the field; an empty field publishes nothing", async () => {
  const v = await openWindow();
  await openPane(v, "s3");
  const field = v.tw.noteField;
  field.set_value("   ");
  state.clicks["pb-session-note-add"]({}, mkcx());
  field.fire("submit", mkcx());
  assert.equal(H.shared[PARK_REQ], undefined, "whitespace publishes nothing");
  field.set_value("  Pinged again ");
  state.clicks["pb-session-note-add"]({}, mkcx());
  assert.deepEqual([H.shared[PARK_REQ].id, H.shared[PARK_REQ].kind, H.shared[PARK_REQ].text], ["s3", "note", "Pinged again"]);
  assert.equal(field.value(), "");
  delete H.shared[PARK_REQ];
  field.set_value("Second");
  field.fire("submit", mkcx());
  assert.deepEqual([H.shared[PARK_REQ].kind, H.shared[PARK_REQ].text], ["note", "Second"]);
  assert.equal(field.value(), "");
});

test("Block opens the reason form in the pane: the foot's Block goes, the field is cleared and focused", async () => {
  const v = await openWindow();
  await openPane(v, "s1");
  v.tw.parkField.set_value("old text");
  const asked = v.tw.parkField.focusAsked;
  state.clicks["pb-session-park"]({}, mkcx());
  redraw(v);
  assert.ok(state.ids.includes("pb-session-park-field"));
  assert.ok(!state.ids.includes("pb-session-park"), "the foot's Block is not drawn");
  assert.ok(state.texts.includes(t("en", "park.title")));
  assert.ok(state.texts.includes(t("en", "park.hint")));
  assert.equal(v.tw.parkField.value(), "");
  assert.ok(v.tw.parkField.focusAsked > asked);
});

test("Enter in the reason field publishes one park request with the trimmed reason and closes the form", async () => {
  const v = await openWindow();
  await openPane(v, "s1");
  state.clicks["pb-session-park"]({}, mkcx());
  v.tw.parkField.set_value("  Жду ответ ");
  v.tw.parkField.fire("submit", mkcx());
  const req = H.shared[PARK_REQ];
  assert.deepEqual([req.id, req.kind, req.reason], ["s1", "park", "Жду ответ"]);
  assert.equal(H.events.filter(([k, key]) => k === "shared" && key === PARK_REQ).length, 1);
  redraw(v);
  assert.ok(!state.ids.includes("pb-session-park-field"), "the form is closed");
  assert.ok(state.ids.includes("pb-session-park"));
});

test("the form's Block with an empty field blocks with an empty reason", async () => {
  const v = await openWindow();
  await openPane(v, "s1");
  state.clicks["pb-session-park"]({}, mkcx());
  redraw(v);
  state.clicks["pb-session-park-set"]({}, mkcx());
  assert.deepEqual([H.shared[PARK_REQ].kind, H.shared[PARK_REQ].reason], ["park", ""]);
});

test("Escape with the form open closes only the form; Cancel closes it and publishes nothing", async () => {
  const v = await openWindow();
  await openPane(v, "s1");
  state.clicks["pb-session-park"]({}, mkcx());
  v.tasksFindEscape(mkcx());
  redraw(v);
  assert.ok(!state.ids.includes("pb-session-park-field"));
  assert.ok(paneShown(), "the pane stays");
  assert.deepEqual(H.closed, [], "the window stays");
  state.clicks["pb-session-park"]({}, mkcx());
  redraw(v);
  state.clicks["pb-session-park-cancel"]({}, mkcx());
  redraw(v);
  assert.ok(!state.ids.includes("pb-session-park-field"));
  assert.equal(H.shared[PARK_REQ], undefined);
});

test("the form closes by itself when the session becomes blocked, and the reason block takes its place", async () => {
  const v = await openWindow();
  await openPane(v, "s1");
  state.clicks["pb-session-park"]({}, mkcx());
  republish(LIVE.map((s) => (s.id === "s1" ? { ...s, parked: { at: NOW, reason: "later" } } : s)));
  redraw(v);
  assert.ok(!state.ids.includes("pb-session-park-field"));
  assert.ok(state.ids.includes("pb-session-unpark"));
  assert.ok(state.texts.includes("later"));
  republish(LIVE);
  redraw(v);
  assert.ok(!state.ids.includes("pb-session-park-field"), "it does not come back on unpark");
});

test("the pane follows the republished card, and closes when the card is gone; a tab switch closes pane and form", async () => {
  const v = await openWindow();
  await openPane(v, "s3");
  republish(LIVE.map((s) => (s.id === "s3" ? { ...s, notes: [...s.notes, { at: NOW, text: "Fresh note" }] } : s)));
  redraw(v);
  assert.ok(state.texts.includes("Fresh note"));
  republish(LIVE.filter((s) => s.id !== "s3"));
  redraw(v);
  assert.ok(!paneShown(), "the card is gone");
  assert.equal(v.sessionPaneModel("en", NOW), null);
  republish(LIVE);
  redraw(v);
  assert.ok(!paneShown(), "it does not come back");
  await openPane(v, "s1");
  state.clicks["pb-session-park"]({}, mkcx());
  state.clicks["pb-tasks-view-board"]({}, mkcx());
  redraw(v);
  state.clicks["pb-tasks-view-sessions"]({}, mkcx());
  redraw(v);
  assert.ok(!paneShown(), "back on Sessions the pane is closed");
  assert.ok(!state.ids.includes("pb-session-park-field"));
});

test("Open session in the pane goes to the session's tab and closes the window", async () => {
  const v = await openWindow();
  await openPane(v, "s1");
  state.clicks["pb-session-open"]({}, mkcx());
  assert.deepEqual(H.runs, [["tab.select", { id: "tab1" }]]);
  assert.deepEqual(H.closed, ["ov1"]);
});

test("the Sessions find field gets the keyboard back when the form closes by Enter or Cancel, and when the pane closes", async () => {
  const v = await openWindow();
  await openPane(v, "s1");
  const find = v.tw.sessionsFind;
  state.clicks["pb-session-park"]({}, mkcx());
  v.tw.parkField.fire("focus", mkcx());
  let asked = find.focusAsked;
  v.tw.parkField.fire("submit", mkcx());
  assert.equal(find.focusAsked, asked + 1, "after Enter");
  v.tw.parkField.fire("blur", mkcx());
  redraw(v);
  state.clicks["pb-session-park"]({}, mkcx());
  v.tw.parkField.fire("focus", mkcx());
  redraw(v);
  asked = find.focusAsked;
  state.clicks["pb-session-park-cancel"]({}, mkcx());
  assert.equal(find.focusAsked, asked + 1, "after Cancel");
  v.tw.parkField.fire("blur", mkcx());
  v.tw.noteField.fire("focus", mkcx());
  asked = find.focusAsked;
  v.tasksFindEscape(mkcx());
  assert.equal(find.focusAsked, asked + 1, "after Escape in the note field closes the pane");
});

test("a render that closes the form because the session got parked asks no focus; the find field gets it on the next tick only if the reason field held it", async () => {
  const parkS1 = () => republish(LIVE.map((s) => (s.id === "s1" ? { ...s, parked: { at: NOW, reason: "x" } } : s)));
  for (const [holder, expected] of [["noteField", 0], ["parkField", 1]]) {
    republish(LIVE);
    const v = await openWindow();
    await openPane(v, "s1");
    state.clicks["pb-session-park"]({}, mkcx());
    v.tw[holder].fire("focus", mkcx());
    const find = v.tw.sessionsFind;
    const asked = find.focusAsked;
    parkS1();
    redraw(v);
    assert.equal(find.focusAsked, asked, `${holder}: no focus during the render`);
    assert.ok(!state.ids.includes("pb-session-park-field"), "the form is closed");
    ticks.forEach((f) => f(mkcx()));
    assert.equal(find.focusAsked, asked + expected, `${holder}: after the tick`);
    ticks.forEach((f) => f(mkcx()));
    assert.equal(find.focusAsked, asked + expected, `${holder}: only once`);
  }
});

test("switching from one open pane to another card does not move the keyboard; the note field keeps it", async () => {
  const v = await openWindow();
  await openPane(v, "s1");
  v.tw.noteField.fire("focus", mkcx());
  const asked = v.tw.sessionsFind.focusAsked;
  v.tasksSessionsHandlers().sessionCard(cardsOf(LIVE).find((c) => c.id === "s3"), mkcx());
  await settle();
  redraw(v);
  ticks.forEach((f) => f(mkcx()));
  assert.equal(v.tw.sessionsFind.focusAsked, asked);
  assert.equal(v.sessionPaneModel("en", NOW).id, "s3");
});

test("a card that gains a task while its pane is open gets the task's text read once", async () => {
  const v = await openWindow();
  await openPane(v, "s1");
  assert.deepEqual(v.asked, []);
  republish(LIVE.map((s) => (s.id === "s1" ? { ...s, task: "AB-1" } : s)));
  for (let i = 0; i < 3; i++) { ticks.forEach((f) => f(mkcx())); redraw(v); }
  await settle();
  redraw(v);
  assert.deepEqual(v.asked, ["AB-1"]);
  assert.ok(markdownTexts().includes(DETAIL.body));
});

const saidShown = () => markdownTexts().includes("Waiting for the format");
const foldClick = (v, cx = mkcx()) => { state.clicks["pb-session-said"]({}, cx); redraw(v); };

test("the last reply starts folded: its head with a chevron is drawn, its text is not", async () => {
  const v = await openWindow();
  await openPane(v, "s3");
  assert.ok(state.ids.includes("pb-session-said"));
  assert.ok(state.texts.includes(t("en", "session.said")));
  assert.ok(!saidShown());
  assert.equal(v.sessionPaneModel("en", NOW).saidOpen, false);
});

test("a click on the last reply's head unfolds it, a second folds it; the click stops at the head and asks for no focus", async () => {
  const v = await openWindow();
  await openPane(v, "s3");
  v.tw.noteField.fire("focus", mkcx());
  const asked = v.tw.sessionsFind.focusAsked;
  let stopped = 0;
  foldClick(v, { ...mkcx(), stop_propagation: () => { stopped++; } });
  assert.ok(saidShown());
  assert.equal(v.sessionPaneModel("en", NOW).saidOpen, true);
  assert.equal(stopped, 1);
  foldClick(v);
  assert.ok(!saidShown());
  assert.equal(v.tw.sessionsFind.focusAsked, asked);
  assert.ok(v.tw.focusedFields.has(v.tw.noteField), "the note field keeps the keyboard");
});

async function cardClick(v, id) {
  v.tasksSessionsHandlers().sessionCard(cardsOf(LIVE).find((c) => c.id === id), mkcx());
  await settle();
  redraw(v);
}

test("opening another card, or the same card again, starts its last reply folded", async () => {
  const v = await openWindow();
  await openPane(v, "s3");
  foldClick(v);
  assert.ok(saidShown());
  await cardClick(v, "s1");
  assert.ok(!markdownTexts().includes("Commit it?"));
  foldClick(v);
  assert.ok(markdownTexts().includes("Commit it?"));
  await cardClick(v, "s3");
  assert.ok(!saidShown());
  foldClick(v);
  await cardClick(v, "s3");
  assert.ok(!paneShown());
  await cardClick(v, "s3");
  assert.ok(!saidShown());
});

test("a session without a last reply has no head to fold", async () => {
  republish(LIVE.map((s) => (s.id === "s1" ? { ...s, said: null } : s)));
  const v = await openWindow();
  await openPane(v, "s1");
  assert.ok(paneShown());
  assert.ok(!state.ids.includes("pb-session-said"));
  assert.ok(!state.texts.includes(t("en", "session.said")));
});

const aboutShown = () => markdownTexts().includes(DETAIL.body);
const aboutClick = (v) => { state.clicks["pb-session-about"]({}, mkcx()); redraw(v); };

test("the task's text starts open; a click on its head folds it, a second unfolds it", async () => {
  const v = await openWindow();
  await openPane(v, "s3");
  assert.ok(state.ids.includes("pb-session-about"));
  assert.ok(aboutShown());
  assert.equal(v.sessionPaneModel("en", NOW).aboutOpen, true);
  aboutClick(v);
  assert.ok(!aboutShown());
  assert.ok(state.texts.includes(t("en", "session.about.task")), "the head stays");
  aboutClick(v);
  assert.ok(aboutShown());
});

test("a folded task section hides the loading line too", async () => {
  let done;
  const v = await openWindow(() => new Promise((r) => { done = r; }));
  state.clicks["pb-sessions-card-s3"]({}, mkcx());
  redraw(v);
  assert.ok(state.texts.includes(t("en", "task.loading")));
  aboutClick(v);
  assert.ok(!state.texts.includes(t("en", "task.loading")));
  done(DETAIL);
  await settle();
});

test("a newly opened pane starts with the task's text open again", async () => {
  const v = await openWindow();
  await openPane(v, "s3");
  aboutClick(v);
  await cardClick(v, "s3");
  await cardClick(v, "s3");
  assert.ok(aboutShown());
});

test("the two sections fold independently", async () => {
  const v = await openWindow();
  await openPane(v, "s3");
  foldClick(v);
  assert.ok(aboutShown() && saidShown());
  aboutClick(v);
  assert.ok(!aboutShown() && saidShown());
  foldClick(v);
  assert.ok(!aboutShown() && !saidShown());
  aboutClick(v);
  assert.ok(aboutShown() && !saidShown());
});
