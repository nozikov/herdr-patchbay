import { test } from "node:test";
import assert from "node:assert/strict";
import { saidNow, unanswered, ANSWER_GRACE, noticeOf, admit, expire, without, stretch, stackAt, untilOf, MOST, STACK } from "../lib/notices.js";

const NOW = Date.UTC(2026, 11, 1, 12, 0, 0);
const AGENTS = [{ address: "t1", tab: "tab1", tab_name: "Herdr tab", status: "blocked" }, { address: "t2", tab: "tab2", tab_name: "Other", status: "done" }];
const TABS = { tab1: { name: "Ревью PR", glyph: "g.svg", hue: 305, project: "patrons" } };
const focus = (terminal) => ({ name: "agent.focus", args: { terminal } });
const make = (p, over = {}) => noticeOf(p, { agents: AGENTS, tabs: TABS, now: NOW, keep: 10, id: "n", ...over });

test("an agent toast takes the session, project and world from patchbay.tabs and its kind from the agent's status", () => {
  const n = make({ title: "Claude needs you", level: "warning", action: focus("t1") });
  assert.equal(n.kind, "waiting");
  assert.equal(n.session, "Ревью PR");
  assert.equal(n.project, "patrons");
  assert.equal(n.hue, 305);
  assert.equal(n.glyph, "g.svg");
  assert.equal(n.until, null, "a card that waits for you has no clock");
});

test("an agent patchbay does not know still shows, named by its Herdr tab", () => {
  const n = make({ title: "Codex finished", action: focus("t2") });
  assert.equal(n.kind, "done");
  assert.equal(n.session, "Other");
  assert.equal(n.project, null);
});

test("a toast that names no known agent keeps Herdr's own title and body and its level", () => {
  const n = make({ title: "Theme failed", body: "bad file", level: "error", action: focus("gone") });
  assert.equal(n.kind, "error");
  assert.equal(n.session, null);
  assert.equal(n.title, "Theme failed");
  assert.equal(n.body, "bad file");
});

test("a machine that needs a login keeps its command for the copy button", () => {
  assert.equal(make({ title: "x", body: "mac1 needs login; run hc machine login mac1" }).login, "mac1");
  assert.equal(make({ title: "x", body: "mac1 needs login; run hc machine login mac2" }).login, null);
});

test("the poster's own timeout wins over the setting; «until closed» never runs out", () => {
  assert.equal(untilOf({ timeout: 2500 }, 10, NOW), NOW + 2500);
  assert.equal(untilOf({}, 30, NOW), NOW + 30000);
  assert.equal(untilOf({}, 0, NOW), null);
  assert.equal(untilOf({}, 7, NOW), NOW + 10000);
});

test("the same agent saying the same again is one card with a count; two sessions of one name stay two", () => {
  const a = make({ title: "x", action: focus("t1") }, { id: "a" });
  const b = make({ title: "x", action: focus("t1") }, { id: "b" });
  const merged = admit([a], b);
  assert.deepEqual(merged.map((n) => [n.id, n.count]), [["a", 2]]);
  assert.equal(admit([a], b, false).length, 2);
  const twin = noticeOf({ title: "x", action: focus("t3") }, { agents: [...AGENTS, { address: "t3", tab: "tab1", status: "blocked" }], tabs: TABS, now: NOW, keep: 10, id: "c" });
  assert.equal(admit([a], twin).length, 2);
});

test("at most three cards: the newest on top, the oldest drops off the screen", () => {
  let list = [];
  for (let i = 0; i < 5; i++) list = admit(list, make({ title: `t${i}` }, { id: `n${i}` }));
  assert.equal(list.length, MOST);
  assert.deepEqual(list.map((n) => n.id), ["n4", "n3", "n2"]);
});

test("cards run out on their clock, are closed by id, and get a few seconds more after the pointer leaves", () => {
  const a = { id: "a", until: NOW + 10 }, b = { id: "b", until: null }, c = { id: "c", until: NOW - 1 };
  assert.deepEqual(expire([a, b, c], NOW).map((n) => n.id), ["a", "b"]);
  assert.deepEqual(without([a, b], "a").map((n) => n.id), ["b"]);
  assert.deepEqual(stretch([a, b], NOW, 3000), [{ id: "a", until: NOW + 3000 }, b]);
});

test("the stack stands at the top right of the work area, in window pixels at the current zoom", () => {
  assert.deepEqual(stackAt({ width: 1728 }, 1), { x: 1728 - STACK.width - STACK.right, y: STACK.top });
  assert.deepEqual(stackAt({ width: 1000 }, 2), { x: 1000 - (STACK.width + STACK.right) * 2, y: STACK.top * 2 });
});


test("Herdr's own toast says the kind in its title («Claude Code finished», «Codex needs you»), whatever the agent's status is by the time it is filed", () => {
  const idle = [{ address: "t9", tab: "tab1", tab_name: "Tab", status: "idle" }];
  const done = noticeOf({ title: "Claude Code finished", body: "herdr-patchbay / Доработка", action: focus("t9") }, { agents: idle, tabs: TABS, now: NOW, keep: 10, id: "x" });
  assert.equal(done.kind, "done");
  assert.equal(done.session, "Ревью PR");
  const asks = noticeOf({ title: "Codex needs you", action: focus("t9") }, { agents: idle, tabs: TABS, now: NOW, keep: 10, id: "y" });
  assert.equal(asks.kind, "waiting");
  assert.equal(noticeOf({ title: "Theme finished", level: "error" }, { agents: idle, tabs: TABS, now: NOW, keep: 10, id: "z" }).kind, "error");
});

test("a card that waits for you stays until you answer: no time limit, and it leaves once its agent is no longer blocked", () => {
  const blocked = [{ address: "t9", tab: "tab1", tab_name: "Tab", status: "blocked" }];
  const n = noticeOf({ title: "Claude Code needs you", action: focus("t9") }, { agents: blocked, tabs: TABS, now: NOW, keep: 10, id: "w" });
  assert.equal(n.until, null);
  assert.equal(unanswered([n], blocked, NOW + 60000).length, 1);
  assert.equal(unanswered([n], [{ ...blocked[0], status: "blocked" }], NOW + 1).length, 1);
  assert.equal(unanswered([n], [{ ...blocked[0], status: "working" }], NOW + 1).length, 1, "not before the grace, the status may lag behind the toast");
  assert.equal(unanswered([n], [{ ...blocked[0], status: "working" }], NOW + ANSWER_GRACE + 1).length, 0);
});

test("the card's third line is what the agent asked or told, read live from Patchbay's tabs so it is there even when it arrives after the toast", () => {
  const n = { kind: "waiting", tab: "tab1", ask: "старый" };
  assert.equal(saidNow(n, { tab1: { ask: "Закоммитить?" } }), "Закоммитить?");
  assert.equal(saidNow(n, {}), "старый");
  assert.equal(saidNow({ kind: "done", tab: "tab1" }, { tab1: { told: "Готово", ask: "x" } }), "Готово");
  assert.equal(saidNow({ kind: "error", tab: "tab1" }, { tab1: { told: "Готово" } }), null);
});

test("an error stays until it is closed, like a card that waits for you; other notices keep their clock", () => {
  assert.equal(make({ title: "Theme failed", level: "error" }).until, null);
  assert.equal(make({ title: "Saved", level: "success" }).until, NOW + 10000);
});

test("a notice may bring its own icon, but only one of a mod's own pictures", () => {
  const given = (icon) => noticeOf({ title: "x", icon }, { now: 0, keep: 10, id: "n" }).icon;
  assert.equal(given("mods/patchbay-disk/icons/disk.svg"), "mods/patchbay-disk/icons/disk.svg");
  assert.equal(given("mods/../../secret.svg"), undefined);
  assert.equal(given("bell"), undefined);
});

const ASKED = { tab2: { name: "Topic", asked: { key: "fw/q1/5", text: "CSV or JSON?" } } };
const finished = (tabs) => make({ title: "Claude finished", action: focus("t2") }, { tabs });

test("a session that ended its turn with a question on the owner's list waits for the owner, it did not finish", () => {
  const n = finished(ASKED);
  assert.deepEqual([n.kind, n.until, saidNow(n, ASKED)], ["waiting", null, "CSV or JSON?"]);
  assert.equal(finished({ tab2: { name: "Topic" } }).kind, "done");
});

test("the card of such a question stays until the question is answered, though the agent is not in a dialog", () => {
  const n = finished(ASKED), later = NOW + ANSWER_GRACE + 1;
  assert.deepEqual(unanswered([n], AGENTS, later, ASKED), [n]);
  assert.deepEqual(unanswered([n], AGENTS, later, { tab2: { name: "Topic" } }), []);
});
