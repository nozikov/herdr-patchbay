import { test } from "node:test";
import assert from "node:assert/strict";
import { anyInPanel, effectivePrefs, inPanel, inPanelWindow, isFolded, isOnBar, isShown, spendOnBar, toggleAllOnBar, toggleFolded, toggleOnBar, togglePanel, togglePanelWindow, toggleProvider, toggleOtherMachines, toggleShowBars, toggleShowLeft, toggleShowResetTime, toggleShowRunOut, toggleSpendOnBar, toggleWindow } from "../lib/prefs.js";

test("layout presets apply until saved prefs exist", () => {
  const props = { hidden: ["codex"], hiddenWindows: ["claude:session"] };
  assert.deepEqual(effectivePrefs(null, props), { hidden: ["codex"], hiddenWindows: ["claude:session"], shownWindows: [], showResetTime: false, showRunOut: false, showLeft: false, showBars: true, otherMachines: false, sessionOnBar: [], panelHidden: [], panelHiddenWindows: [], folded: [], spendOnBar: {} });
  assert.deepEqual(effectivePrefs({ hidden: [], hiddenWindows: [] }, props), { hidden: [], hiddenWindows: [], shownWindows: [], showResetTime: false, showRunOut: false, showLeft: false, showBars: true, otherMachines: false, sessionOnBar: [], panelHidden: [], panelHiddenWindows: [], folded: [], spendOnBar: {} });
  assert.deepEqual(effectivePrefs(null, {}), { hidden: [], hiddenWindows: [], shownWindows: [], showResetTime: false, showRunOut: false, showLeft: false, showBars: true, otherMachines: false, sessionOnBar: [], panelHidden: [], panelHiddenWindows: [], folded: [], spendOnBar: {} });
  assert.deepEqual(effectivePrefs(undefined, undefined), { hidden: [], hiddenWindows: [], shownWindows: [], showResetTime: false, showRunOut: false, showLeft: false, showBars: true, otherMachines: false, sessionOnBar: [], panelHidden: [], panelHiddenWindows: [], folded: [], spendOnBar: {} });
});

test("anything not listed is shown, including new windows", () => {
  const p = { hidden: ["codex"], hiddenWindows: ["claude:session"] };
  assert.equal(isShown(p, "claude"), true);
  assert.equal(isShown(p, "codex"), false);
  assert.equal(isShown(p, "claude", "session"), false);
  assert.equal(isShown(p, "claude", "weekly_scoped:Opus"), true);
  assert.equal(isShown(p, "codex", "codex:primary"), false, "window of a hidden provider");
});

test("toggles round-trip and don't mutate", () => {
  const p0 = { hidden: [], hiddenWindows: [] };
  const p1 = toggleProvider(p0, "codex");
  assert.deepEqual(p1.hidden, ["codex"]);
  assert.deepEqual(p0.hidden, []);
  assert.deepEqual(toggleProvider(p1, "codex").hidden, []);
  const p2 = toggleWindow(p0, "claude", "weekly_scoped:Fable");
  assert.deepEqual(p2.hiddenWindows, ["claude:weekly_scoped:Fable"]);
  assert.deepEqual(toggleWindow(p2, "claude", "weekly_scoped:Fable").hiddenWindows, []);
});

test("reset time is off by default and a layout can preset it", () => {
  assert.equal(effectivePrefs(null, {}).showResetTime, false);
  assert.equal(effectivePrefs(null, { showResetTime: true }).showResetTime, true);
  assert.equal(effectivePrefs({ hidden: [], hiddenWindows: [] }, { showResetTime: true }).showResetTime, false, "saved prefs win");
});

test("toggleShowResetTime round-trips and doesn't mutate", () => {
  const p0 = { hidden: ["codex"], hiddenWindows: [], showResetTime: false };
  const p1 = toggleShowResetTime(p0);
  assert.equal(p1.showResetTime, true);
  assert.equal(p0.showResetTime, false);
  assert.deepEqual(p1.hidden, ["codex"]);
  assert.equal(toggleShowResetTime(p1).showResetTime, false);
});

test("hiding a provider or window keeps the reset time choice", () => {
  const p = { hidden: [], hiddenWindows: [], showResetTime: true };
  assert.equal(toggleProvider(p, "codex").showResetTime, true);
  assert.equal(toggleWindow(p, "claude", "session").showResetTime, true);
});

test("session numbers stay off the bar until ticked, and a layout can preset them", () => {
  assert.equal(isOnBar(effectivePrefs(null, {}), "context"), false);
  assert.equal(isOnBar(effectivePrefs(null, { sessionOnBar: ["calls"] }), "calls"), true);
});

test("toggleOnBar round-trips and doesn't mutate", () => {
  const p0 = effectivePrefs(null, {});
  const p1 = toggleOnBar(p0, "calls");
  assert.equal(isOnBar(p1, "calls"), true);
  assert.equal(isOnBar(p0, "calls"), false);
  assert.equal(isOnBar(toggleOnBar(p1, "calls"), "calls"), false);
});

test("every toggle keeps the other choices", () => {
  const p = { hidden: ["codex"], hiddenWindows: ["a:b"], showResetTime: true, sessionOnBar: ["calls"] };
  for (const q of [toggleProvider(p, "x"), toggleWindow(p, "x", "y"), toggleShowResetTime(p)]) assert.deepEqual(q.sessionOnBar, ["calls"]);
  assert.equal(toggleOnBar(p, "context").showResetTime, true);
});

test("bars show until switched off, and old saved prefs keep them", () => {
  assert.equal(effectivePrefs({ hidden: [], hiddenWindows: [] }, null).showBars, true);
  assert.equal(effectivePrefs({ showBars: false }, null).showBars, false);
});

test("toggleShowBars flips only that choice", () => {
  const p = effectivePrefs({ hidden: ["codex"] }, null);
  const off = toggleShowBars(p);
  assert.deepEqual(off, { ...p, showBars: false });
  assert.equal(toggleShowBars(off).showBars, true);
});

test("old prefs: nothing folded, everything in the panel, no spend choice", () => {
  const p = effectivePrefs({ hidden: ["codex"], hiddenWindows: ["claude:session"] }, undefined);
  assert.deepEqual([p.panelHidden, p.folded, p.spendOnBar], [[], [], {}]);
  assert.equal(inPanel(p, "codex"), true, "hidden still means the bar only");
  assert.equal(inPanel(p, "session"), true);
  assert.equal(isFolded(p, "claude"), false);
  assert.equal(isShown(p, "codex"), false);
});
test("panel, fold and spend choices flip and keep the rest", () => {
  let p = effectivePrefs({ hidden: ["codex"], showResetTime: true }, undefined);
  p = togglePanel(p, "claude"); p = togglePanel(p, "session"); p = toggleFolded(p, "codex");
  assert.equal(inPanel(p, "claude"), false);
  assert.equal(inPanel(p, "session"), false);
  assert.equal(isFolded(p, "codex"), true);
  assert.deepEqual([p.hidden, p.showResetTime], [["codex"], true]);
  assert.equal(inPanel(togglePanel(p, "claude"), "claude"), true);
});
test("spend on the bar: default until chosen, then the choice wins", () => {
  const p = effectivePrefs(null, undefined);
  assert.equal(spendOnBar(p, "opencode", false), false);
  assert.equal(spendOnBar(p, "opencode", true), true);
  const on = toggleSpendOnBar(p, "opencode", false);
  assert.equal(spendOnBar(on, "opencode", false), true);
  assert.equal(spendOnBar(toggleSpendOnBar(on, "opencode", true), "opencode", true), false);
});
test("every existing toggle keeps the new keys", () => {
  const p = toggleFolded(togglePanel(effectivePrefs(null, undefined), "pi"), "claude");
  for (const q of [toggleProvider(p, "codex"), toggleWindow(p, "claude", "session"), toggleShowResetTime(p), toggleShowBars(p), toggleOnBar(p, "calls")]) {
    assert.deepEqual([q.panelHidden, q.folded], [["pi"], ["claude"]]);
  }
});

test("toggleAllOnBar: any of the rows on the bar takes them all off, none puts them all on, others stay", () => {
  const rows = ["context", "calls"];
  const p = { ...effectivePrefs(null, undefined), sessionOnBar: ["other", "calls"] };
  const off = toggleAllOnBar(p, rows);
  assert.deepEqual(off.sessionOnBar, ["other"]);
  assert.deepEqual(toggleAllOnBar(off, rows).sessionOnBar, ["other", "context", "calls"]);
});

const OFF_BAR = true;

test("a window off the bar by default: shown only once ticked, untouched by the opt-out list", () => {
  const p = effectivePrefs(null, undefined);
  assert.equal(isShown(p, "agy", "3p-5h", OFF_BAR), false);
  assert.equal(isShown(p, "agy", "gemini-5h"), true);
  const on = toggleWindow(p, "agy", "3p-5h", OFF_BAR);
  assert.deepEqual([on.shownWindows, on.hiddenWindows], [["agy:3p-5h"], []]);
  assert.equal(isShown(on, "agy", "3p-5h", OFF_BAR), true);
  assert.equal(isShown(toggleProvider(on, "agy"), "agy", "3p-5h", OFF_BAR), false, "a hidden provider hides it too");
  const off = toggleWindow(on, "agy", "3p-5h", OFF_BAR);
  assert.deepEqual([off.shownWindows, isShown(off, "agy", "3p-5h", OFF_BAR)], [[], false]);
  assert.deepEqual(p.shownWindows, [], "no mutation");
  assert.equal(isShown({ hidden: [], hiddenWindows: ["agy:3p-5h"] }, "agy", "3p-5h", OFF_BAR), false, "hiddenWindows doesn't switch it on");
});

test("old saved prefs and presets read as before: no window ticked on, and the opt-out list still works", () => {
  const old = { hidden: [], hiddenWindows: ["claude:session"], showResetTime: true };
  const p = effectivePrefs(old, undefined);
  assert.deepEqual(p.shownWindows, []);
  assert.deepEqual([isShown(p, "claude", "session"), isShown(p, "claude", "weekly_all"), isShown(p, "agy", "3p-weekly", OFF_BAR)], [false, true, false]);
  assert.deepEqual(effectivePrefs(null, { shownWindows: ["agy:3p-5h"] }).shownWindows, ["agy:3p-5h"], "a layout can preset it");
  assert.deepEqual(toggleWindow(p, "claude", "session").hiddenWindows, [], "a window on the bar by default toggles in the opt-out list");
});

test("every toggle keeps the windows ticked on", () => {
  const p = toggleWindow(effectivePrefs(null, undefined), "agy", "3p-5h", OFF_BAR);
  for (const q of [toggleProvider(p, "codex"), toggleWindow(p, "claude", "session"), toggleShowResetTime(p), toggleShowBars(p), toggleOnBar(p, "calls"), togglePanel(p, "pi"), toggleFolded(p, "claude"), toggleSpendOnBar(p, "pi", false)]) {
    assert.deepEqual(q.shownWindows, ["agy:3p-5h"]);
  }
});

test("otherMachines: off unless saved on, and toggles", () => {
  assert.equal(effectivePrefs(null, null).otherMachines, false);
  assert.equal(effectivePrefs({ otherMachines: "yes" }, null).otherMachines, false);
  const on = toggleOtherMachines(effectivePrefs(null, null));
  assert.equal(on.otherMachines, true);
  assert.equal(toggleOtherMachines(on).otherMachines, false);
});

test("run-out time and percent left: off unless saved on, each flips alone", () => {
  const p = effectivePrefs({ hidden: ["codex"], showResetTime: true, showRunOut: "yes", showLeft: 1 }, undefined);
  assert.deepEqual([p.showRunOut, p.showLeft], [false, false]);
  assert.deepEqual(toggleShowRunOut(p), { ...p, showRunOut: true });
  assert.deepEqual(toggleShowLeft(p), { ...p, showLeft: true });
  assert.deepEqual([toggleShowRunOut(toggleShowRunOut(p)), toggleShowLeft(toggleShowLeft(p))], [p, p]);
});

const LIMITS = ["session", "weekly_all", "fable"];
const inWindow = (p) => LIMITS.filter((w) => inPanelWindow(p, "claude", w));

test("a limit's Window box takes that limit only, and never touches the bar", () => {
  const p = effectivePrefs({ hiddenWindows: ["claude:session"], panelHidden: ["pi"] }, undefined);
  const off = togglePanelWindow(p, "claude", "fable", LIMITS);
  assert.deepEqual(inWindow(off), ["session", "weekly_all"]);
  assert.deepEqual([off.hidden, off.hiddenWindows, off.panelHidden], [[], ["claude:session"], ["pi"]]);
  assert.deepEqual(togglePanelWindow(off, "claude", "fable", LIMITS), p);
});

test("the last limit's box takes the agent out of the window, and the agent's box brings every limit back", () => {
  const p = effectivePrefs(null, undefined);
  const none = LIMITS.reduce((q, w) => togglePanelWindow(q, "claude", w, LIMITS), p);
  assert.deepEqual([none.panelHidden, inWindow(none), anyInPanel(none, "claude", LIMITS)], [["claude"], [], false]);
  assert.deepEqual(togglePanel(none, "claude", LIMITS), p);
});

test("the agent's box remembers which limits were in the window", () => {
  const some = togglePanelWindow(effectivePrefs(null, undefined), "claude", "fable", LIMITS);
  const off = togglePanel(some, "claude", LIMITS);
  assert.deepEqual(inWindow(off), []);
  assert.deepEqual(togglePanel(off, "claude", LIMITS), some);
});

test("a limit's box ticked while its agent is out brings back that limit alone", () => {
  const off = effectivePrefs({ panelHidden: ["claude", "pi"] }, undefined);
  const one = togglePanelWindow(off, "claude", "weekly_all", LIMITS);
  assert.deepEqual([one.panelHidden, inWindow(one)], [["pi"], ["weekly_all"]]);
});

test("every known limit hidden one by one still leaves the agent's box able to bring them back", () => {
  const p = effectivePrefs({ panelHiddenWindows: LIMITS.map((w) => `claude:${w}`) }, undefined);
  assert.equal(anyInPanel(p, "claude", LIMITS), false);
  assert.deepEqual(inWindow(togglePanel(p, "claude", LIMITS)), LIMITS);
  assert.deepEqual(inWindow(togglePanel({ ...p, panelHidden: ["claude"] }, "claude", LIMITS)), LIMITS);
});
