import "./stubs/hooks.mjs";
import { test, beforeEach, after, mock } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost } from "./stubs/ui.mjs";

const { default: Patchbay } = await import("../main.js");
const { PARK_REQ } = await import("../roles/shared.js");

const NOW = Date.UTC(2026, 10, 18, 12);
mock.timers.enable({ apis: ["Date"], now: NOW });
after(() => mock.timers.reset());
const SESSION = { id: "s1", name: "Афиша событий", state: "idle", program: "claude" };
const cx = { notify() {}, spawn() {}, stop_propagation() {}, timer: { every() {}, after: (_ms, f) => f() } };

beforeEach(() => resetHost({ props: { role: "park", overlay: "ovP", session: SESSION, lang: "ru", dark: true } }));

function window() {
  const v = new Patchbay();
  v.init({}, cx);
  return v;
}

test("park window: the cursor is in the reason field when it opens, and it draws", () => {
  const v = window();
  assert.ok(v.pa.inputs.reason.focusAsked >= 1);
  assert.equal(v.pa.focus, "reason");
  assert.ok(v.render());
});

test("park window: Enter in the field publishes the block with the typed reason and closes the window", () => {
  const v = window();
  v.pa.inputs.reason.set_value("  Жду ответ ");
  v.pa.inputs.reason.fire("submit", cx);
  assert.deepEqual(H.shared[PARK_REQ], { at: NOW, id: "s1", kind: "park", reason: "Жду ответ" });
  assert.deepEqual(H.closed, ["ovP"]);
});

test("park window: an empty field blocks with an empty reason", () => {
  const v = window();
  v.pa.inputs.reason.fire("submit", cx);
  assert.deepEqual(H.shared[PARK_REQ], { at: NOW, id: "s1", kind: "park", reason: "" });
});

test("park window: Escape closes without a request; other keys do nothing", () => {
  const v = window();
  v.parkKeys({ keystroke: "a" }, cx);
  assert.deepEqual(H.closed, []);
  v.parkKeys({ keystroke: "escape" }, cx);
  assert.deepEqual(H.closed, ["ovP"]);
  assert.equal(H.shared[PARK_REQ], undefined);
});

test("park window: without a session it publishes nothing and only closes", () => {
  resetHost({ props: { role: "park", overlay: "ovP", lang: "ru" } });
  const v = window();
  v.pa.inputs.reason.fire("submit", cx);
  assert.equal(H.shared[PARK_REQ], undefined);
  assert.deepEqual(H.closed, ["ovP"]);
});
