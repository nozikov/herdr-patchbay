import { test } from "node:test";
import assert from "node:assert/strict";
import { state } from "./stubs/ui.mjs";
import { S, tr, draw, model, c, cx, handlers } from "./sidebar-kit.mjs";

const LIT = "mods/patchbay/icons/star.svg", LINE = "mods/patchbay/icons/star-line.svg";
const ROWS = [S("mine", "idle", 4, { star: true }), S("plain", "idle", 3), S("lead", "idle", 2, { coordinates: "sh", projectId: null })];
const drawn = (path) => state.svgs.filter((x) => x === path).length;
const listed = (tab) => ROWS.map((s) => (tab === "status" ? { ...s, state: "working" } : s));

for (const tab of ["worlds", "status"]) {
  test(`${tab}: a lit star is always seen, an outline only under the pointer`, () => {
    draw(model(tab, listed(tab)));
    assert.deepEqual([drawn(LIT), drawn(LINE)], [1, 0]);
    draw(model(tab, listed(tab)), { over: "s:plain" });
    assert.deepEqual([drawn(LIT), drawn(LINE)], [1, 1]);
    draw(model(tab, listed(tab)), { over: "s:mine" });
    assert.deepEqual([drawn(LIT), drawn(LINE)], [1, 0]);
  });

  test(`${tab}: a coordinator is offered no star`, () => {
    draw(model(tab, listed(tab)), { over: "s:lead" });
    assert.equal(drawn(LINE), 0);
  });
}

test("Status: the free starred ones fold into one line with their number", () => {
  draw(model("status", ROWS));
  assert.ok(state.calls.some((x) => x[0] === "child" && x[1] === `${tr("star.own")} · 1`));
  assert.ok(!state.calls.some((x) => x[0] === "id" && x[1] === "pb-st-mine"));
  assert.ok(state.calls.some((x) => x[0] === "text_color" && x[1] === c.star));
});

test("a press on the star is the star's own: it does not open the session", () => {
  const log = [];
  draw(model("worlds", ROWS), { over: "s:plain" }, handlers(log));
  let stopped = 0;
  state.clicks["pb-star-plain"]({}, { ...cx, stop_propagation() { stopped++; } });
  assert.deepEqual([log.map((x) => x.slice(0, 2)), stopped], [[["star", "plain"]], 1]);
});
