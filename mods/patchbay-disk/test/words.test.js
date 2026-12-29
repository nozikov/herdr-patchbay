import { test } from "node:test";
import assert from "node:assert/strict";
import { LOW_KB, lowStep, parseDf } from "../lib/free.js";
import { changedText, sizeText, whyText } from "../lib/words.js";
import { uiOf, hostUi, FALLBACK } from "../lib.js";
import { tokens } from "../../patchbay/lib/tokens.js";

const GB = 1024 * 1024;
const space = (freeKb) => ({ totalKb: 460 * GB, freeKb });

test("the free space is read from df, and an answer that is not one is no number", () => {
  const stdout = "Filesystem   1024-blocks      Used Available Capacity iused      ifree %iused  Mounted on\n/dev/disk3s5   482797652 340400668 109402668    76% 4259410 1094026680    0%   /System/Volumes/Data\n";
  assert.deepEqual(parseDf({ code: 0, stdout }), { totalKb: 482797652, freeKb: 109402668 });
  assert.equal(parseDf({ code: 1, stdout }), null);
  assert.equal(parseDf({ code: 0, stdout: "" }), null);
  assert.equal(parseDf(null), null);
});

test("the disk is low under 30 GB, not at 30, and each fall below it warns once however often it is measured", () => {
  const seen = [31, 30, 29, 28, 5, 30, 29, 29].map((gb) => gb * GB);
  let low = false;
  const warned = seen.map((kb) => { const step = lowStep(space(kb), low); low = step.low; return step.warn; });
  assert.deepEqual(warned, [false, false, true, false, false, false, true, false]);
  assert.equal(LOW_KB, 30 * GB);
});

test("a start of Herdr with the disk still low, and a measurement that failed, warn of nothing", () => {
  assert.deepEqual(lowStep(space(3 * GB), true), { low: true, warn: false });
  assert.deepEqual(lowStep(null, true), { low: true, warn: false });
  assert.deepEqual(lowStep(null, undefined), { low: false, warn: false });
});

test("sizes are rounded down from a gigabyte on, so the window never promises more than there is", () => {
  assert.deepEqual([103.9 * GB, 9.59 * GB, GB, 700 * 1024, 3, 0].map((kb) => sizeText(kb, "en")), ["103 GB", "9.5 GB", "1.0 GB", "700 MB", "1 MB", "0 MB"]);
  assert.equal(sizeText(9.59 * GB, "ru"), "9,5 ГБ");
});

test("a coordinator's folder says the day it changed", () => {
  const now = new Date(2026, 11, 29, 9).getTime(), at = (...d) => new Date(...d).getTime();
  assert.equal(changedText(at(2026, 11, 29, 0, 1), now, "en"), "Files, changed today");
  assert.equal(changedText(at(2026, 11, 28, 23, 59), now, "en"), "Files, changed yesterday");
  assert.equal(changedText(at(2026, 11, 3), now, "en"), "Files, changed 03.12.2026");
  assert.equal(changedText(null, now, "en"), "Files");
});

test("a reason names its number in the right form and the real main branch", () => {
  assert.equal(whyText({ why: "unsaved", n: 1 }, "en"), "Unsaved work: 1 file");
  assert.equal(whyText({ why: "unsaved", n: 4 }, "ru"), "Несохранённая работа: 4 файла");
  assert.equal(whyText({ why: "ready", base: "master" }, "en"), "In master, session closed");
  assert.equal(whyText(null, "en"), "Checking");
});

test("the published look is laid over the fallback", () => {
  assert.deepEqual(uiOf(undefined).color, FALLBACK.color);
  assert.equal(uiOf({ lang: "ru", color: { acc: "#123456" } }).color.btn, "#123456");
});

test("the look with nothing published follows Herdr's theme", () => {
  assert.deepEqual(uiOf(hostUi({ dark: false })).color, tokens(false).color);
  assert.deepEqual(uiOf(hostUi({ dark: false, theme_light: "patchbay-light-neutral" })).color, tokens(false, "normal", "neutral").color);
  assert.equal(uiOf(hostUi({ dark: true })).color.panel, FALLBACK.color.panel);
  assert.equal(uiOf({ dark: true }).color.panel, FALLBACK.color.panel);
});
