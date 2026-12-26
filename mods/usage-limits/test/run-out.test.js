import { test } from "node:test";
import assert from "node:assert/strict";
import { runOut } from "../lib/format.js";
import { barModel, cardModel, chooseDensity, segmentView } from "../lib/view.js";
import { settingsRows } from "../lib/settings.js";
import { effectivePrefs, togglePanelWindow } from "../lib/prefs.js";
import { errorReport, makeWindow, okReport } from "../lib/report.js";
import claude from "../providers/claude.js";
import { NOW } from "./_util.js";

const MINUTE = 60;
const HOUR = 3600;
const DAY = 24 * HOUR;
const fiveHour = (percent, resetsIn = 3 * HOUR) => makeWindow({ id: "5h", short: "5h", long: "5-hour", percent, resetsAt: NOW + resetsIn, durationSec: 5 * HOUR });
const weekly = (percent, resetsIn = 58 * HOUR) => makeWindow({ id: "wk", short: "wk", long: "Weekly", percent, resetsAt: NOW + resetsIn, durationSec: 7 * DAY });
const answered = (windows, at = NOW) => {
  const report = okReport("x", at, windows, "max");
  return { claude: { report, lastGood: report, installed: true } };
};
const RUN_OUT = effectivePrefs({ showRunOut: true }, undefined);
const LEFT = effectivePrefs({ showLeft: true }, undefined);
const PLAIN = effectivePrefs(null, undefined);
const card = (states, prefs) => cardModel(states, NOW, [claude], prefs).groups[0];
const bar = (states, prefs) => barModel(states, prefs, NOW, [claude]).groups[0];

test("runOut: the average pace since the window began, amber, and red under an hour", () => {
  assert.deepEqual(runOut(fiveHour(50), NOW, NOW), { text: "2h 0m", brief: "2h", level: "warn" });
  assert.deepEqual(runOut(fiveHour(80), NOW, NOW), { text: "30m", brief: "30m", level: "hot" });
  assert.equal(runOut(fiveHour(60, 3.5 * HOUR), NOW, NOW).level, "warn", "exactly an hour");
});

test("runOut: worked out at the reading, counted down to now", () => {
  const w = fiveHour(50);
  assert.equal(runOut(w, NOW, NOW + 10 * MINUTE).text, "1h 50m");
  assert.equal(runOut(w, NOW, NOW + 2 * HOUR), null, "its time has passed");
});

test("runOut: nothing when the limit lasts until its reset", () => {
  assert.equal(runOut(fiveHour(40), NOW, NOW), null, "both at the same moment");
  assert.equal(runOut(fiveHour(20), NOW, NOW), null);
});

test("runOut: nothing until a fifth of the window has passed", () => {
  assert.equal(runOut(fiveHour(50, 4 * HOUR + 1), NOW, NOW), null);
  assert.equal(runOut(fiveHour(50, 4 * HOUR), NOW, NOW).text, "1h 0m");
});

test("runOut: nothing for 0%, 100%, or no reset, duration or reading", () => {
  for (const w of [fiveHour(0), fiveHour(100), fiveHour(104), { ...fiveHour(50), resetsAt: null }, { ...fiveHour(50), durationSec: null }]) assert.equal(runOut(w, NOW, NOW), null);
  assert.equal(runOut(fiveHour(50), null, NOW), null);
});

test("window: the run-out takes the reset time's place, the other limits keep theirs", () => {
  const [early, calm] = card(answered([fiveHour(80), weekly(20)]), RUN_OUT).rows;
  assert.deepEqual([early.left, early.leftLevel], ["30m", "hot"]);
  assert.deepEqual([calm.left, calm.leftLevel], ["2d 10h", undefined]);
  assert.equal(early.hint, "Tick: 40% of the time has passed.\nYou've used 80%, so you're using it up too fast:\nat this pace it runs out before it resets.");
});

test("window: a hint never says on pace beside an hourglass", () => {
  const hint = (prefs) => card(answered([weekly(74)]), prefs).rows[0].hint;
  assert.match(hint(PLAIN), /you're on pace/);
  assert.match(hint(RUN_OUT), /too fast:\nat this pace/);
});

test("window: a folded agent shows the run-out of its busiest limit", () => {
  const g = card(answered([fiveHour(50), weekly(74)]), { ...RUN_OUT, folded: ["claude"] });
  assert.deepEqual([g.summary.id, g.summary.left, g.summary.leftLevel], ["wk", "1d 14h", "warn"]);
});

test("window and bar: no run-out from an old or failed reading, or with the option off", () => {
  const good = answered([fiveHour(80)]);
  const old = answered([fiveHour(80)], NOW - 901);
  const failed = { claude: { ...good.claude, report: errorReport("x", "offline", NOW) } };
  for (const [states, prefs] of [[old, RUN_OUT], [failed, RUN_OUT], [good, PLAIN]]) {
    assert.deepEqual([card(states, prefs).rows[0].left, card(states, prefs).rows[0].leftLevel], ["3h 0m", undefined]);
    assert.deepEqual([bar(states, prefs).segments[0].text, bar(states, prefs).segments[0].runOut], ["80% · 3h 0m", undefined]);
  }
});

test("bar: a calm limit that runs out early says when, with no reset time beside it", () => {
  const s = segmentView(fiveHour(50), NOW, { ...RUN_OUT, showResetTime: true }, NOW);
  assert.deepEqual([s.text, s.brief, s.level, s.runOut.text], ["50%", "50%", "ok", "2h 0m"]);
});

test("bar: the run-out takes room, so a narrow bar gives its parts up sooner", () => {
  const states = answered([fiveHour(50)]);
  const density = (prefs, width) => chooseDensity(barModel(states, prefs, NOW, [claude]), width);
  assert.deepEqual([density(PLAIN, 110), density(RUN_OUT, 110), density(RUN_OUT, 160)], [0, 2, 0]);
});

test("percent left: numbers, bar and tick turn round, colors and the busiest limit don't", () => {
  const states = answered([fiveHour(92, HOUR), weekly(20)]);
  const g = card(states, LEFT);
  assert.deepEqual([g.rows[0].percent, g.rows[0].level, g.summary.id], ["8%", "hot", "5h"]);
  assert.ok(Math.abs(g.rows[0].fill - 0.08) < 1e-9);
  assert.ok(Math.abs(g.rows[0].tick - 0.2) < 1e-9);
  assert.equal(g.rows[0].hint, "Tick: 20% of the time is left.\nYou have 8% left, so you're using it up too fast.");
  const [s] = bar(states, LEFT).segments;
  assert.deepEqual([s.text, s.level], ["8% · 1h 0m", "hot"]);
  assert.ok(Math.abs(s.tick - 0.2) < 1e-9);
});

test("percent left: never under 0, and a passed reset is still a dash", () => {
  assert.equal(segmentView(fiveHour(130), NOW, LEFT).text, "0% · 3h 0m");
  assert.equal(segmentView(fiveHour(50, -1), NOW, LEFT).text, "—");
});

test("window: a limit out of it is gone from the rows and the folded line, and stays on the bar", () => {
  const states = answered([fiveHour(92), weekly(20)]);
  const ids = ["5h", "wk"];
  const one = togglePanelWindow(PLAIN, "claude", "5h", ids);
  assert.deepEqual([card(states, one).rows.map((r) => r.id), card(states, one).summary.id], [["wk"], "wk"]);
  const none = togglePanelWindow(one, "claude", "wk", ids);
  assert.equal(card(states, none), undefined);
  assert.equal(cardModel(states, NOW, [claude], { ...PLAIN, panelHiddenWindows: ["claude:5h", "claude:wk"] }).empty, true);
  assert.deepEqual(bar(states, none), bar(states, PLAIN));
  const boxes = (prefs) => settingsRows(prefs, states, [claude]).map((r) => [r.inPanel, ...r.windows.map((w) => w.inPanel)])[0];
  assert.deepEqual([boxes(PLAIN), boxes(one), boxes(none)], [[true, true, true], [true, false, true], [false, false, false]]);
});
