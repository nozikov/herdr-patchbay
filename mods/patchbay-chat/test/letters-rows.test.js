import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state } from "./stubs/ui.mjs";
import { chat } from "./rows-snapshot.mjs";
import { marksOf } from "../marks.js";
import { lettersOf, keyOfLetter } from "../letters.js";
import { letterCount } from "../phrases.js";
import { uiOf } from "../lib.js";
import ru from "../../patchbay/lib/locales/ru.js";

const user = (id, text) => ({ kind: "user", id, text, at: 1 });
const agent = (id, text) => ({ kind: "agent", id, text, at: 2 });
const BUNDLE = "[be / API] Done.\nTests green\n\n[be / Front] Stuck\n\n[Owner's answer to q1 / Video] Publish?\nYes";

function rowsOf(items) {
  const c = chat({ addr: "t1", kind: "claude", phase: "ready" });
  c.status = () => "idle";
  c.busy = () => "idle";
  c.conv.items = items;
  return { c, rows: c.rows() };
}
const words = (c, x) => { state.calls = []; c.row(x, c.tk, "v-"); const out = state.calls.filter((k) => k[0] === "child" && typeof k[1] === "string").map((k) => k[1]); state.calls = null; return out; };

const RECORD = (over = {}) => ({ kind: "done", session: { id: "s1", name: "API", address: "t9" }, world: { id: "fw", name: "Eastley" }, project: "be", task: "756", branch: "fix/756", reason: null, gone: false, worktree: "756-api", ...over });
const DONE = "[be / API] Done: It works.\nTests green";
function withCard(text, record) {
  const item = user("u1", text), made = rowsOf([item]);
  made.c.letterCards = new Map([[keyOfLetter(lettersOf(item)[0]), record]]);
  return { ...made, rows: made.c.rows() };
}
const kinds = (rows) => rows.map((r) => r.kind).filter((k) => k === "report" || k === "reportopen" || k === "user");

test("a bundle is one block with a row for each report, and the owner's answer his own words under its question", () => {
  const { c, rows } = rowsOf([user("u1", BUNDLE)]);
  const [api, front, answer] = rows.filter((r) => r.kind === "report" || r.kind === "user");
  assert.deepEqual([api.id, api.first, api.last, front.first, front.last], ["u1", true, false, false, true]);
  assert.deepEqual([answer.head, answer.text], ["Video · Publish?", "Yes"]);
  assert.deepEqual(words(c, api), ["2 reports came in", "API", "Done.", "be"]);
  assert.deepEqual(words(c, front), ["Front", "Stuck", "be"]);
  assert.ok(!rows.slice(rows.indexOf(api), rows.indexOf(front)).some((r) => r.kind === "gap"));
});

test("a bundle with a block's notice is not counted as reports", () => {
  const { c, rows } = rowsOf([user("u1", '[be / API] Done.\n\n[Patchbay] The session "Front" (t9) is no longer blocked.')]);
  assert.equal(words(c, rows.find((r) => r.kind === "report"))[0], "News: 2");
});

test("a single report has no count over it", () => {
  const { c, rows } = rowsOf([user("u1", "[be / API] Done.")]);
  assert.deepEqual(words(c, rows.find((r) => r.kind === "report")), ["API", "Done.", "be"]);
});

test("a card says the state, the owner's line, the world and project, the task and the worktree", () => {
  const { c, rows } = withCard(DONE, RECORD());
  assert.deepEqual(words(c, rows.find((r) => r.kind === "report")), ["API", "Finished", "It works.", "Eastley · be", "#756", "worktree", "fix/756"]);
  const plain = withCard(DONE, RECORD({ worktree: false, branch: "main", task: "acme/be#7" }));
  assert.deepEqual(words(plain.c, plain.rows.find((r) => r.kind === "report")).slice(3), ["Eastley · be", "#7", "project folder"]);
});

test("a report sent once more says so on its card", () => {
  const { c, rows } = rowsOf([user("u1", "[be / API] (Sent again: this may have reached you already.) Done.")]);
  assert.deepEqual(words(c, rows.find((r) => r.kind === "report")), ["API", "Done.", "be", "sent again"]);
});

test("a block without a reason, and its lifting, are said in calm words", () => {
  const at = withCard('[Patchbay] The owner blocked the session "API" (t9): no reason given. Leave it alone: x.', RECORD({ kind: "blocked" }));
  assert.deepEqual(words(at.c, at.rows.find((r) => r.kind === "report")).slice(0, 3), ["API", "Blocked", "No reason given"]);
  const off = withCard('[Patchbay] The session "API" (t9) is no longer blocked.', RECORD({ kind: "unblocked" }));
  assert.deepEqual(words(off.c, off.rows.find((r) => r.kind === "report")).slice(0, 3), ["API", "Unblocked", "It can go on working"]);
  const gone = withCard('[Patchbay] The session "API" (t9) is no longer blocked: it was unblocked or removed.', RECORD({ kind: "unblocked", gone: true }));
  assert.deepEqual(words(gone.c, gone.rows.find((r) => r.kind === "report")).slice(0, 3), ["API", "Unblocked", "Eastley · be"]);
});

test("a press unfolds only that report: its details and the way to its session; a second press folds it", () => {
  const { c, rows } = rowsOf([user("u1", BUNDLE)]);
  const [row] = rows.filter((r) => r.kind === "report"), before = c.key(row);
  c.clickRow(row.id, rows, { notify() {} });
  const open = c.rows();
  assert.deepEqual(kinds(open), ["report", "reportopen", "report", "user"]);
  assert.notEqual(c.key(open.find((r) => r.id === row.id)), before);
  c.press = { x: c.edges().right - 5, at: Date.now() };
  c.clickRow("u1:open", open, { notify() {} });
  assert.deepEqual(kinds(c.rows()), ["report", "report", "user"]);
});

test("the button asks the panel to open the session: its terminal goes along only while that name still sits in it", () => {
  const { c } = withCard(DONE, RECORD());
  c.opened.add("u1");
  const press = (name) => {
    state.shared = { ...state.shared, "patchbay.sessions": { rows: [{ address: "t9", name }] } };
    c.press = { x: c.edges().left + 60, at: Date.now() };
    c.clickRow("u1:open", c.rows(), { notify() {} });
    const { at: _at, ...act } = state.shared["patchbay.menu.act"];
    return act;
  };
  assert.deepEqual(press("API"), { name: "openAsked", kind: "session", id: "s1", address: "t9", sessionName: "API" });
  assert.equal(press("Another").address, null);
  assert.ok(c.opened.has("u1"));
  state.shared = null;
});

test("a card that came after the row was drawn changes the row's measured key", () => {
  const item = user("u1", DONE), { c, rows } = rowsOf([item]);
  const before = c.key(rows.find((r) => r.kind === "report"));
  c.letterCards = new Map([[keyOfLetter(lettersOf(item)[0]), RECORD()]]);
  assert.notEqual(c.key(c.rows().find((r) => r.kind === "report")), before);
});

test("rows of letters register no handler, as every row of the virtual list", () => {
  const { c, rows } = rowsOf([user("u1", BUNDLE)]);
  Object.assign(state, { inRenderer: true, hits: [] });
  for (const x of rows) c.row(x, c.tk, "v0-");
  state.inRenderer = false;
  assert.deepEqual(state.hits, []);
});

test("reports are not the owner's questions among the marks", () => {
  const said = [user("u1", "Do it"), agent("a1", "ok"), user("u2", "[be / API] Done."), agent("a2", "seen"), user("u3", "Next")];
  assert.deepEqual(marksOf(said).map((m) => m.id), ["u1", "u3"]);
});

test("the count is said by the rules of Russian", () => {
  const T = Object.fromEntries(Object.entries(ru).filter(([k]) => k.startsWith("chat.")).map(([k, v]) => [k.slice(5), v]));
  assert.deepEqual([1, 3, 5, 21].map((n) => letterCount(n, { ...uiOf(null).text, ...T }, "ru")), ["Пришёл 1 отчёт", "Пришло 3 отчёта", "Пришло 5 отчётов", "Пришёл 21 отчёт"]);
});

test("a card is guessed as tall as it is drawn: 87 px with one line, room for the time of a block above its button", () => {
  const { c, rows } = withCard(DONE, RECORD());
  assert.equal(c.guess(rows.find((r) => r.kind === "report")), 87);
  const blocked = withCard("[be / API] Wait", RECORD({ kind: "blocked", reason: "Wait" }));
  blocked.c.opened.add("u1");
  assert.equal(blocked.c.guess(blocked.c.rows().find((r) => r.kind === "reportopen")), 78);
});
