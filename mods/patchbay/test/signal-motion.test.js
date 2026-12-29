import "./stubs/hooks.mjs";
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { state, reset } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";

const { signal, tile, stillView } = await import("../ui/signal.js");
const GLYPH = "icons/claude.svg";
const SECOND = 1000;
const MOTION_SECONDS = 10;
const STEP_MS = 175;
const HOUR = 3600 * SECOND;
const moving = () => state.calls.some((x) => x[0] === "loop" || x[0] === "spin");

function atTime(run) {
  mock.timers.enable({ apis: ["Date"], now: Date.UTC(2026, 11, 20, 9, 0) });
  try { return run((ms) => mock.timers.tick(ms)); } finally { mock.timers.reset(); }
}

const drawn = (draw) => { reset(); draw(); return moving(); };

const steps = () => state.calls.filter((x) => x[0] === "frames").map((x) => x[2]);

test("a waiting light moves only its first ten seconds in the state: one endless animation on screen keeps the whole window drawing 30 frames a second", () => {
  const tk = tokens(true);
  atTime((tick) => {
    assert.ok(drawn(() => signal("waiting", tk, GLYPH, "s-wait")));
    assert.ok(drawn(() => tile("waiting", tk, GLYPH, "s-tile")));
    tick(MOTION_SECONDS * SECOND - 1);
    assert.ok(drawn(() => signal("waiting", tk, GLYPH, "s-wait")));
    tick(1);
    assert.equal(drawn(() => signal("waiting", tk, GLYPH, "s-wait")), false);
    assert.equal(drawn(() => tile("waiting", tk, GLYPH, "s-tile")), false);
    reset();
    signal("waiting", tk, GLYPH, "s-wait");
    assert.ok(!state.calls.some((x) => x[0] === "opacity"), "it stands at full strength");
  });
});

test("a working light hops for as long as the session works, in steps of 175 ms and never by an endless animation: the owner must see who works, and a step costs one frame", () => {
  const tk = tokens(true);
  atTime((tick) => {
    for (const draw of [() => signal("working", tk, GLYPH, "s-run"), () => tile("working", tk, GLYPH, "s-run"), () => signal("working", tk, null, "s-run")]) {
      assert.equal(drawn(draw), false);
      assert.deepEqual(steps(), [STEP_MS]);
    }
    tick(HOUR);
    assert.equal(drawn(() => signal("working", tk, GLYPH, "s-run")), false);
    assert.deepEqual(steps(), [STEP_MS]);
  });
});

test("the hop is the old bounce cut into four steps: from the middle down to 1 px under the rest, back, and up to 2 px over it", () => {
  const tk = tokens(true);
  reset();
  signal("working", tk, GLYPH, "s-hop");
  const rest = (tk.size.icon - tk.size.glyph) / 2;
  const [, lines, ms] = state.calls.find((x) => x[0] === "frames");
  const lineHeight = 1.5;
  assert.ok(state.calls.some((x) => x[0] === "line_height" && x[1] === `${lineHeight}px`));
  assert.ok(state.calls.some((x) => x[0] === "top" && x[1] === rest - 2 - lineHeight));
  assert.deepEqual(lines.map((text) => rest - 2 - lineHeight + text.split("\n").length * lineHeight - rest), [-0.5, 1, -0.5, -2]);
  assert.equal(ms * lines.length, 700);
  assert.ok(state.calls.some((x) => x[0] === "invisible"), "the spacer that moves the glyph is not seen");
});

test("a new state moves again, and a light without a key never moves or steps", () => {
  const tk = tokens(true);
  atTime((tick) => {
    signal("waiting", tk, null, "s-again");
    tick(MOTION_SECONDS * SECOND);
    assert.equal(drawn(() => signal("waiting", tk, null, "s-again")), false);
    signal("done", tk, null, "s-again");
    assert.ok(drawn(() => signal("waiting", tk, null, "s-again")));
    assert.equal(drawn(() => signal("waiting", tk, GLYPH)), false);
    for (const draw of [() => tile("working", tk, GLYPH), () => signal("working", tk, GLYPH), () => signal("working", tk, null)]) {
      assert.equal(drawn(draw), false);
      assert.deepEqual(steps(), []);
    }
    reset();
    signal("working", tk, GLYPH);
    const rest = (tk.size.icon - tk.size.glyph) / 2;
    assert.ok(state.calls.some((x) => x[0] === "top" && x[1] === rest), "it stands at the centre of its pad");
  });
});

test("a view is drawn again once its last moving light must stop, and nothing is set up while nothing moves", () => {
  const tk = tokens(true);
  const timers = [];
  let notified = 0;
  class Lights { render() { return signal(this.state, tk, GLYPH, "s-view"); } }
  stillView(Lights);
  new Lights().render.call({ state: "idle" });
  const view = new Lights();
  const cx = { timer: { after: (ms, run) => timers.push({ ms, run }) } };
  atTime((tick) => {
    view.state = "idle";
    view.render(cx);
    assert.equal(timers.length, 0);
    view.state = "waiting";
    view.render(cx);
    view.render(cx);
    assert.equal(timers.length, 1);
    assert.ok(timers[0].ms > MOTION_SECONDS * SECOND && timers[0].ms < MOTION_SECONDS * SECOND + SECOND);
    tick(timers[0].ms);
    timers[0].run({ notify: () => { notified += 1; } });
    assert.equal(notified, 1);
    assert.equal(drawn(() => view.render(cx)), false);
    assert.equal(timers.length, 1);
    view.state = "done";
    view.render(cx);
    view.state = "waiting";
    view.render(cx);
    assert.equal(timers.length, 2, "a later state of the same view sets its own stop");
  });
});

test("a light drawn after the render, as a list's row is, and rendered again only once it should stand: the stop is asked for at once, never in the past, which Herdr refuses", () => {
  const tk = tokens(true);
  const delays = [], runs = [];
  class Lights { render() { return this.state ? signal(this.state, tk, GLYPH, this.key) : null; } }
  stillView(Lights);
  const view = new Lights();
  const cx = { timer: { after: (ms, run) => {
    if (ms < 0 || Number.isNaN(ms)) throw new Error(`cx.timer.after(ms, fn) expects a non-negative number of milliseconds, got ${ms}`);
    delays.push(ms);
    runs.push(run);
  } } };
  atTime((tick) => {
    signal("waiting", tk, GLYPH, "s-row");
    tick(4 * MOTION_SECONDS * SECOND);
    view.render(cx);
    assert.deepEqual(delays, [0]);
    runs[0]({ notify: () => {} });
    Object.assign(view, { state: "waiting", key: "s-later" });
    view.render(cx);
    assert.equal(delays.length, 2, "the view still sets its later stops");
    assert.ok(delays[1] > MOTION_SECONDS * SECOND);
  });
});
