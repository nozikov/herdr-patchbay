import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { peekModel, peekRow, PEEK_CHILDREN, PEEK_TEXT, PEEK_CHILD_TEXT } from "../lib/peek.js";
import { t } from "../lib/i18n.js";

const tr = (k, p) => t("en", k, p);
const HOME = "/Users/me";
const session = { id: "s1", name: "Search", state: "done", cwd: `${HOME}/code/app`, program: { key: "claude", icon: "icons/claude.svg" },
  children: [{ id: "c1", kind: "task", name: "Run tests", state: "working", task: "run   the\nsuite", program: null }] };
const row = { sessionId: "s1", name: "Search", project: "app", full: "Pages of 50.\n\nMore below.", line: "Pages of 50." };

test("the card lists the session first, then its children, each with a state word", () => {
  const m = peekModel(session, row, tr, HOME);
  assert.equal(m.title, "Search");
  assert.equal(m.project, "app");
  assert.deepEqual(m.items.map((x) => [x.kind, x.name, x.state, x.word]),
    [["self", "Search", "done", tr("peek.state.done")], ["child", "Run tests", "working", tr("peek.state.working")]]);
});

test("the session shows its last answer on one line and its folder from home; a child shows its task on one line", () => {
  const [self, child] = peekModel(session, row, tr, HOME).items;
  assert.equal(self.text, "Pages of 50. More below.");
  assert.equal(self.cwd, "~/code/app");
  assert.equal(self.glyph, "icons/claude.svg");
  assert.equal(child.text, "run the suite");
  assert.equal(child.cwd, undefined);
});

test("a long answer is cut, a session without children is one item, many children are capped", () => {
  const long = peekModel({ ...session, children: [] }, { ...row, full: "x".repeat(500) }, tr, HOME);
  assert.equal(long.items.length, 1);
  assert.equal([...long.items[0].text].length, PEEK_TEXT);
  const many = Array.from({ length: 20 }, (_, i) => ({ id: `c${i}`, name: `c${i}`, state: "idle" }));
  assert.equal(peekModel({ ...session, children: many }, row, tr, HOME).items.length, 1 + PEEK_CHILDREN);
});

test("an unknown state reads as idle; no answer gives no text", () => {
  const m = peekModel({ ...session, state: "seen", children: [] }, { ...row, full: null, line: null }, tr, HOME);
  assert.equal(m.items[0].word, tr("peek.state.idle"));
  assert.equal(m.items[0].text, null);
});

test("a working session shows its own last words, not the list's helpers line; a child's task is cut shorter", () => {
  const busy = { ...session, state: "working", said: "Checking the env vars.", children: [{ id: "c", name: "Review", state: "working", task: "y".repeat(300) }] };
  const [self, child] = peekModel(busy, { ...row, lineKind: "helpers", full: "helpers working: 1" }, tr, HOME).items;
  assert.equal(self.text, "Checking the env vars.");
  assert.equal([...child.text].length, PEEK_CHILD_TEXT);
});

test("a row from Worlds is completed from the session: project from the config, the last answer, the task and the branch", () => {
  const config = { worlds: [{ id: "w", hue: 10, projects: [{ id: "p", name: "App" }] }] };
  const s = { ...session, projectId: "p", outcome: "Done with pages.", task: "#12 Pages", branch: "pages", children: [] };
  const r = peekRow(s, config, tr);
  assert.equal(r.project, "App");
  const [self] = peekModel(s, r, tr, HOME).items;
  assert.equal(self.text, "Done with pages.");
  assert.equal(self.task, "#12 Pages");
  assert.equal(self.cwd, "~/code/app · pages");
});

test("a click or a right click on a row closes its card and keeps it shut until the pointer leaves that row", async () => {
  const { peekMethods } = await import("../roles/peek.js");
  const timers = [];
  const cx = { timer: { after: (_ms, f) => timers.push(f) } };
  const view = { ...peekMethods, peek: null, peekMuted: null, wtLook: () => ({ lang: "en" }), sessions: () => [], config: {} };
  const e = { position: { x: 10, y: 20 }, local_position: { x: 2, y: 3 }, bounds: { width: 100, height: 40 } };
  view.peekMove({ sessionId: "a" }, e, cx);
  assert.equal(view.peek?.id, "a");
  view.peekMute("a");
  assert.equal(view.peek, null);
  view.peekMove({ sessionId: "a" }, e, cx);
  assert.equal(view.peek, null, "muted: moving on the clicked row opens nothing");
  view.peekMove({ sessionId: "b" }, e, cx);
  assert.equal(view.peek?.id, "b", "another row still opens its card");
  view.peekLeave("a", cx, true);
  view.peekMove({ sessionId: "a" }, e, cx);
  assert.equal(view.peek?.id, "a", "after leaving the row the card works again");
});

test("a card mark of another session or from before this hover neither keeps nor closes this card; a drag opens no card", async () => {
  const { peekMethods, PEEK_IN, PEEK_CLOSED } = await import("../roles/peek.js");
  const { H } = await import("./stubs/ui.mjs");
  const timers = [];
  const cx = { timer: { after: (_ms, f) => timers.push(f) } };
  const view = { ...peekMethods, peek: null, peekMuted: null, drag: null, wtLook: () => ({ lang: "en" }), sessions: () => [], config: {} };
  const e = { position: { x: 10, y: 20 }, local_position: { x: 2, y: 3 }, bounds: { width: 100, height: 40 } };
  H.shared[PEEK_CLOSED] = { id: "other", at: Date.now() + 1000 };
  view.peekMove({ sessionId: "a" }, e, cx);
  const ticket = view.peek;
  view.peekMove({ sessionId: "a" }, e, cx);
  assert.equal(view.peek, ticket, "another session's close does not restart this one");
  H.shared[PEEK_IN] = { id: "a", at: ticket.at - 1 };
  view.peekLeave("a", cx, true);
  timers.at(-1)();
  assert.equal(view.peek, null, "a pointer-on-card mark older than this hover does not keep the card");
  view.drag = { id: "s" };
  view.peekMove({ sessionId: "b" }, e, cx);
  assert.equal(view.peek, null);
});

test("a working session's word carries how long its turn runs; children beyond the cap become one «more» line", () => {
  const now = Date.now();
  const kids = Array.from({ length: PEEK_CHILDREN + 3 }, (_, i) => ({ id: `c${i}`, name: `c${i}`, state: "working" }));
  const m = peekModel({ ...session, state: "working", turnAt: now - 12 * 60000, children: kids }, row, tr, HOME, { lang: "en", now });
  assert.equal(m.items[0].word, `${tr("peek.state.working")} · ${t("en", "age.m", { n: 12 })}`);
  assert.equal(m.items.length, 1 + PEEK_CHILDREN);
  assert.equal(m.more, tr("peek.more", { n: 3 }));
  assert.equal(peekModel({ ...session, children: [] }, row, tr, HOME).more, null);
});

test("the card grows with its content up to PEEK_MAX_H and never has a fixed height", async () => {
  const { state, reset } = await import("./stubs/ui.mjs");
  const { tokens } = await import("../lib/tokens.js");
  const { peekView, PEEK_MAX_H } = await import("../ui/peek.js");
  reset();
  peekView(peekModel(session, row, tr, HOME), tokens(true), () => {});
  assert.ok(state.calls.some((x) => x[0] === "max_h" && x[1] === PEEK_MAX_H));
  assert.ok(!state.calls.some((x) => x[0] === "h"));
});
