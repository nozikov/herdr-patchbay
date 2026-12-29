import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost } from "./stubs/ui.mjs";
import { BOARD_SAID, shortSaid, boardShare, saidShown } from "../lib/board-said.js";
import { sessionLines } from "../lib/state-lines.js";

const { tasksSessionsMethods } = await import("../roles/tasks-sessions.js");
const { clearDeadShared, DEAD_SHARED_KEYS } = await import("../roles/dead-shared.js");
const { SESSION_SAID, SESSION_SAID_ASK } = await import("../roles/shared.js");

const LONG = `Сделал.\n\n${"слово ".repeat(800)}конец`;
const cx = { notify() {} };

beforeEach(() => resetHost());

test("the board carries the last reply as one line of at most 300 letters; a short reply stays whole, a missing one stays null", () => {
  const cut = shortSaid(LONG);
  assert.equal([...cut].length, BOARD_SAID);
  assert.ok(cut.startsWith("Сделал. слово") && cut.endsWith("…"));
  assert.equal(shortSaid("Готово,\n  жду ревью"), "Готово, жду ревью");
  assert.equal(shortSaid(null), null);
});

test("only the asked session's full reply leaves the board, and only while it is asked", () => {
  const cards = [{ id: "a", said: LONG }, { id: "b", said: "коротко" }, { id: "c", said: null }];
  const asked = boardShare(cards, { id: "a" });
  assert.deepEqual(asked.full, { id: "a", said: LONG });
  assert.deepEqual(asked.cards.map((c) => c.said), [shortSaid(LONG), "коротко", null]);
  assert.equal(boardShare(cards, null).full, null);
  assert.equal(boardShare(cards, { id: "gone" }).full, null);
});

test("the pane shows the full reply once it has come for its own card, the board's line until then or for another card", () => {
  const card = { id: "a", said: "кратко…" };
  assert.equal(saidShown(card, null), "кратко…");
  assert.equal(saidShown(card, { id: "b", said: LONG }), "кратко…");
  assert.equal(saidShown(card, { id: "a", said: LONG }), LONG);
});

test("patchbay-state's said line reads the same from the short board line as from the full reply", () => {
  const card = (said) => ({ id: "s", name: "S", address: "t1", state: "idle", since: 0, said, words: null });
  const lines = (said) => sessionLines(card(said), { project: null, now: 0, you: false }).join("\n");
  assert.equal(lines(shortSaid(LONG)), lines(LONG));
});

function paneView(card) {
  const tw = { session: null, tab: "sessions", start: 0, snap: null, details: new Map(), focusedFields: new Set(), parking: false };
  H.shared["patchbay.sessions.board"] = { boot: 1, cards: [card] };
  return Object.assign(Object.create(tasksSessionsMethods), { tw, tasksOnSessions: () => true, tasksPaneFetch() {} });
}

test("opening the fold Where it stopped asks the sidebar for that session's full reply; closing it, another card or closing the pane takes the ask back", () => {
  const view = paneView({ id: "a", said: shortSaid(LONG) });
  view.sessionPaneOpen({ id: "a" }, cx);
  assert.equal(H.shared[SESSION_SAID_ASK] ?? null, null);
  view.sessionFold("saidOpen", cx);
  assert.deepEqual(H.shared[SESSION_SAID_ASK], { id: "a" });
  H.shared[SESSION_SAID] = { id: "a", said: LONG };
  assert.equal(view.sessionPaneModel("en", 0).said, LONG);
  view.sessionFold("saidOpen", cx);
  assert.equal(H.shared[SESSION_SAID_ASK], null);
  view.sessionFold("saidOpen", cx);
  view.sessionPaneClose(cx);
  assert.equal(H.shared[SESSION_SAID_ASK], null);
});

test("the sidebar clears the keys of removed features and probes once: a key already empty is not written again, a live key is never touched", () => {
  H.shared["patchbay.factory"] = { rows: [1, 2, 3] };
  H.shared["pb.turn4"] = 1;
  H.shared["patchbay.sessions.board"] = { cards: [] };
  H.shared[SESSION_SAID_ASK] = { id: "old" };
  clearDeadShared();
  assert.deepEqual(H.events.filter(([kind]) => kind === "shared").map(([, key]) => key).sort(), ["patchbay.factory", SESSION_SAID_ASK, "pb.turn4"].sort());
  assert.equal(H.shared["patchbay.factory"], null);
  assert.deepEqual(H.shared["patchbay.sessions.board"], { cards: [] });
  H.events.length = 0;
  clearDeadShared();
  assert.deepEqual(H.events, []);
  assert.ok(DEAD_SHARED_KEYS.every((key) => /^(patchbay|pb)\./.test(key)));
});

test("a card that is awake carries no mark about sleep, as nobody reads one", () => {
  const { cards } = boardShare([{ id: "a", asleep: false }, { id: "b", asleep: true }], null);
  assert.deepEqual(cards, [{ id: "a" }, { id: "b", asleep: true }]);
});
