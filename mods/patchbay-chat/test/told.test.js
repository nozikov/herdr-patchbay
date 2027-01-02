import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { state } from "./stubs/ui.mjs";
import { chat } from "./rows-snapshot.mjs";
import { tellText } from "../../patchbay/lib/session-tell.js";

const { passedOn } = await import("../passed-on.js");
const { lettersIn } = await import("../letters.js");
const { ownWords } = await import("../whole-log.js");
const { toldWaiting } = await import("../ui/told.js");
const { OWNER_VERDICTS, SESSIONS, TOLD } = await import("../chat/shared.js");
const COORD = { name: "Coordinator", address: "t9" };
const SAID = "Dates are UTC\n\n[Owner's answer to q1] Lift?\nYes";
const cx = { notify() {} };
let c;

beforeEach(() => {
  Object.assign(state, { sets: [], agents: [{ address: "t1", status: "idle", tab: "tab1", app: "claude" }], shared: { [SESSIONS]: { rows: [{ id: "s1", address: "t1" }] } } });
  c = chat({ addr: "t1", phase: "ready", kind: "claude", height: 800 });
});

function draw() {
  Object.assign(state, { capture: true, handlers: [], calls: [], trace: [] });
  try { toldWaiting(c, c.tk); } finally { state.capture = false; }
  const texts = state.calls.filter((x) => x[0] === "child" && typeof x[1] === "string").map((x) => x[1]);
  const clicks = state.handlers.filter((h) => h[0] === "on_click").map((h) => h[1]);
  Object.assign(state, { calls: null, trace: null, handlers: null });
  return { texts, clicks };
}

test("Patchbay's own words of a passed message are read back whole, and are neither a letter nor the owner's words", () => {
  const byCoordinator = tellText({ card: COORD, coordinator: true }, 'Eastley "old"', SAID), bySession = tellText({ card: { name: "API", address: "t4" }, coordinator: false }, "Eastley", SAID);
  assert.deepEqual([passedOn(byCoordinator), passedOn(bySession)], [{ by: null, text: SAID }, { by: "API", text: SAID }]);
  for (const text of [byCoordinator, bySession]) {
    assert.equal(lettersIn(text), null);
    assert.equal(ownWords({ kind: "user", text }), false);
  }
  assert.equal(passedOn("[Patchbay] The owner keeps the block"), null);
});

test("in the session it is a quiet row that names who wrote", () => {
  c.conv = { items: [{ kind: "user", id: "u1", text: tellText({ card: COORD, coordinator: true }, "Eastley", "Dates are UTC") }] };
  c.status = () => "idle";
  const [row] = c.rows().filter((x) => x.kind === "brief");
  assert.deepEqual([row.label, row.text], ["Message from the coordinator", "Dates are UTC"]);
});

test("a message that waits stands over the box with the reason; the cross posts the press and «Undo» takes its place", () => {
  state.shared[TOLD] = { waiting: [{ key: "k1", to: "s1", address: "t1", by: null, text: "Dates are UTC\nmore", why: "draft" }, { key: "k2", to: "s2", address: "t2", by: null, text: "Other", why: "draft" }] };
  c.toldTick(cx);
  const { texts, clicks } = draw();
  assert.deepEqual(texts, ["From the coordinator:", "Dates are UTC", "Waits: your text is in the terminal", "Open terminal"]);
  clicks.at(-1)({ stop_propagation() {} }, { ...cx, stop_propagation() {} });
  assert.deepEqual(state.shared[OWNER_VERDICTS].map(({ action, id }) => [action, id]), [["untell", "k1"]]);
  assert.deepEqual(draw().texts.toSorted(), ["The coordinator's message is not sent, it will be told", "Undo"]);
});

test("with nothing waiting nothing is drawn", () => {
  c.toldTick(cx);
  assert.equal(toldWaiting(c, c.tk), null);
});
