import { test } from "node:test";
import assert from "node:assert/strict";
import { uiOf, FALLBACK } from "../lib.js";
import { t } from "../lib/i18n.js";

test("no published value: the fallback palette and English", () => {
  const ui = uiOf(undefined);
  assert.deepEqual(ui.color, FALLBACK.color);
  assert.equal(ui.lang, "en");
  assert.deepEqual(ui.worlds, []);
});

test("a published value is laid over the fallback", () => {
  const worlds = [{ id: "sh", hue: 305, projects: [] }];
  const ui = uiOf({ color: { panel: "#fff" }, lang: "ru", worlds });
  assert.equal(ui.color.panel, "#fff");
  assert.equal(ui.lang, "ru");
  assert.deepEqual(ui.worlds, worlds);
});

test("the button colour follows the published accent, else the fallback", () => {
  assert.equal(uiOf({ color: {} }).color.btn, FALLBACK.color.btn);
  assert.equal(uiOf({ color: { acc: "#123456" } }).color.btn, "#123456");
});

test("a world's channel colour comes from its hue", () => {
  assert.match(uiOf(undefined).channel(305), /^#[0-9a-f]{6}$/);
  assert.notEqual(uiOf({ dark: false }).channel(305), uiOf({ dark: true }).channel(305));
});

test("labels: parameters are filled, an unknown language is English", () => {
  assert.equal(t("ru", "stop", { name: "java", pid: 7 }), "Остановить java (PID 7)");
  assert.equal(t("xx", "title"), t("en", "title"));
});
