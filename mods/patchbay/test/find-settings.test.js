import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, dirname } from "node:path";
import { SETTING_ROWS, settingRows } from "../lib/find-settings.js";
import { SECTION_IDS } from "../lib/settings.js";
import { shortcutGroups } from "../lib/shortcuts.js";
import { FIRST_MESSAGE_KEYS } from "../lib/trackers.js";
import ru from "../lib/locales/ru.js";
import en from "../lib/locales/en.js";

const UI = join(dirname(fileURLToPath(import.meta.url)), "..", "ui");
const LITERAL = /settingRow\(\s*(?:v\.)?t\("([^"]+)"\)/g;
const FIRST_ARG = /settingRow\(\s*([^,]+),/g;
const DYNAMIC_COVERED_BY_TABLE = new Set([
  "t(`settings.keys.${r.id}`)",
  "t(`settings.trackers.first.${k}`)",
  "t(`settings.trackers.${a}.name`)",
]);

function drawnKeys() {
  const files = readdirSync(UI).filter((f) => /^settings-.*\.js$/.test(f));
  return files.flatMap((f) => [...readFileSync(join(UI, f), "utf8").matchAll(LITERAL)].map((m) => m[1]));
}

test("Density is found in the general section", () => {
  const row = settingRows("ru").find((r) => r.title === "Плотность");
  assert.equal(row.meta, "Настройки › Основные");
  assert.equal(row.section, "general");
  assert.equal(row.kind, "settings");
  assert.equal(row.where, "Настройки › Основные › Плотность");
  assert.equal(row.row, row.id);
});

test("the table follows the section order", () => {
  assert.deepEqual(SETTING_ROWS.map(([s]) => s), [...SECTION_IDS]);
});

test("every settings row a section draws can be found by Search everywhere", () => {
  const known = new Set(SETTING_ROWS.flatMap(([, keys]) => keys));
  const missing = drawnKeys().filter((k) => !known.has(k));
  assert.ok(drawnKeys().length > 30);
  assert.deepEqual([...new Set(missing)], []);
});

test("every searchable key has a title in both languages", () => {
  for (const [, keys] of SETTING_ROWS) {
    for (const key of keys) {
      assert.ok(Object.hasOwn(ru, key), `ru ${key}`);
      assert.ok(Object.hasOwn(en, key), `en ${key}`);
    }
  }
});

test("a row without a sub gets an empty one and ids are unique", () => {
  const rows = settingRows("en");
  assert.equal(rows.find((r) => r.id === "settings.worlds.hue").sub, "");
  assert.ok(rows.find((r) => r.id === "settings.general.density").sub.length > 0);
  assert.equal(new Set(rows.map((r) => r.id)).size, rows.length);
});

test("a settings row whose label is not a literal key is a known dynamic case the table covers", () => {
  const files = readdirSync(UI).filter((f) => /^settings-.*\.js$/.test(f));
  const odd = files.flatMap((f) => [...readFileSync(join(UI, f), "utf8").matchAll(FIRST_ARG)].map((m) => m[1].trim()))
    .filter((arg) => !/^(?:v\.)?t\("[^"]+"\)$/.test(arg) && !DYNAMIC_COVERED_BY_TABLE.has(arg));
  assert.deepEqual(odd, []);
});

test("brand rows of the trackers can be found by name", () => {
  const titles = settingRows("ru").map((r) => r.title);
  for (const name of ["Jira", "GitLab", "GitHub"]) assert.ok(titles.includes(name), name);
});

test("the shortcut and first-message rows follow their own lists, so a new one is found without a second list", () => {
  const keys = new Map(SETTING_ROWS);
  const shortcuts = shortcutGroups([]).flatMap((g) => g.rows.map((r) => `settings.keys.${r.id}`));
  assert.deepEqual(keys.get("shortcuts").slice(0, shortcuts.length), shortcuts);
  for (const k of FIRST_MESSAGE_KEYS) assert.ok(keys.get("trackers").includes(`settings.trackers.first.${k}`), k);
});
