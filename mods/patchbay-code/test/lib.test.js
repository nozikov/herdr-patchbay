import { test } from "node:test";
import assert from "node:assert/strict";
import { FALLBACK, uiOf } from "../lib.js";
import { t } from "../lib/i18n.js";

test("the code tab has fallback colours and no add tint before the sidebar publishes its UI", () => {
  const ui = uiOf(undefined);
  assert.deepEqual(ui.color, FALLBACK.color);
  assert.deepEqual(ui.size, FALLBACK.size);
  assert.deepEqual(ui.font, { ui: "Inter", mono: "JetBrains Mono" });
  assert.equal(ui.tint.add, null);
  assert.equal(ui.dark, true);
  assert.equal(ui.lang, "en");
});

test("the published palette, fonts, sizes and language override the code tab fallback", () => {
  const ui = uiOf({ color: { fg: "#x", acc: "#b" }, tint: { add: "#a" }, lang: "ru", dark: false,
    size: { row: 24 }, font: { mono: "Custom Mono" } });
  assert.equal(ui.color.fg, "#x");
  assert.equal(ui.color.btn, "#b");
  assert.equal(ui.tint.add, "#a");
  assert.equal(ui.lang, "ru");
  assert.equal(ui.dark, false);
  assert.equal(ui.size.row, 24);
  assert.deepEqual(ui.font, { ui: "Inter", mono: "Custom Mono" });
  assert.equal(FALLBACK.size.row, 30);
});

test("null published fields keep the code tab usable with its fallback", () => {
  const ui = uiOf({ color: null, size: null, font: null, tint: null });
  assert.deepEqual(ui.color, FALLBACK.color);
  assert.deepEqual(ui.font, FALLBACK.font);
  assert.equal(ui.tint.add, null);
});

test("code tab translations fill lookup counts and names", () => {
  assert.equal(t("ru", "lookupUsagesCount", { n: 3 }), "использований: 3");
  assert.equal(t("en", "lookupDefs", { word: "findUser" }), "Choose a declaration of «findUser»");
  assert.equal(t("ru", "lookupUsagesIn", { file: "UserService" }), "в UserService");
});

test("an unknown language uses English and an unknown key stays readable", () => {
  assert.equal(t("xx", "nothingFound"), "Nothing found");
  assert.equal(t("toString", "searching"), "Searching…");
  assert.equal(t("ru", "missing"), "missing");
  assert.equal(t("ru", "lookupUsagesCount"), "использований: {n}");
});
