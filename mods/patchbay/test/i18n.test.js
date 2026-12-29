import { test } from "node:test";
import assert from "node:assert/strict";
import { t, formatAge, formatClock, formatWhen } from "../lib/i18n.js";
import en from "../lib/locales/en.js";
import ru from "../lib/locales/ru.js";

test("age", () => {
  assert.equal(formatAge("en", 30e3), "now"); assert.equal(formatAge("en", 2 * 60e3), "2m");
  assert.equal(formatAge("en", 15 * 3600e3), "15h"); assert.equal(formatAge("en", 3 * 86400e3), "3d");
  assert.equal(formatAge("ru", 2 * 60e3), "2 мин"); assert.equal(formatAge("ru", 30e3), "сейчас");
});
test("fallbacks", () => {
  assert.equal(t("en", "queue.title"), "Waiting for you"); assert.equal(t("ru", "queue.title"), "Ждут вас");
  assert.equal(t("de", "queue.title"), "Waiting for you", "a language there is no dictionary for: English");
  assert.equal(t("en", "no.such.key"), "no.such.key"); assert.equal(t("en", "sidebar.sleeping", { n: 14 }), "14 sleeping");
});

test("the sidebar's empty list", () => {
  assert.equal(t("en", "sidebar.none"), "No sessions");
  assert.equal(t("ru", "sidebar.none"), "Нет сессий");
});

const KEYS_ALLOWED_TO_FALL_BACK_TO_ENGLISH = [];
test("en and ru have the same keys and {params}: every English key has its Russian one, punctuation such as sep too, and no Russian key is left over from a removed one", () => {
  const ek = Object.keys(en), rk = Object.keys(ru);
  assert.deepEqual(ek.filter((k) => !Object.hasOwn(ru, k) && !KEYS_ALLOWED_TO_FALL_BACK_TO_ENGLISH.includes(k)), [], "missing in ru");
  assert.deepEqual(rk.filter((k) => !Object.hasOwn(en, k)), [], "only in ru");
  for (const k of ek) {
    const params = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
    if (Object.hasOwn(ru, k)) assert.deepEqual(params(ru[k]), params(en[k]), `${k}: the same {params}`);
  }
});

test("Russian counts read right for any number, no plural rules", () => {
  for (const n of [1, 2, 5, 21]) {
    assert.equal(t("ru", "sidebar.sleepingN", { n }), `спящих: ${n}`);
    assert.equal(t("ru", "count.working", { n }), `работают: ${n}`);
    assert.equal(t("en", "sidebar.sleepingN", { n }), `${n} sleeping`);
  }
});

test("formatClock: the local time, hours and minutes two digits each", () => {
  assert.equal(formatClock(new Date(2026, 10, 9, 8, 41).getTime()), "08:41");
  assert.equal(formatClock(new Date(2026, 10, 9, 19, 5).getTime()), "19:05");
});

test("formatWhen: today, yesterday, else the local day and a two-digit month", () => {
  const now = new Date(2026, 10, 16, 10, 0).getTime();
  assert.equal(formatWhen("en", new Date(2026, 10, 16, 8, 41).getTime(), now), "today 08:41");
  assert.equal(formatWhen("en", new Date(2026, 10, 15, 19, 10).getTime(), now), "yesterday 19:10");
  assert.equal(formatWhen("en", new Date(2026, 10, 9, 19, 10).getTime(), now), "9.11 19:10");
  assert.equal(formatWhen("en", new Date(2026, 2, 3, 7, 0).getTime(), now), "3.03 07:00");
  assert.equal(formatWhen("ru", new Date(2026, 10, 15, 19, 10).getTime(), now), "вчера 19:10");
});
