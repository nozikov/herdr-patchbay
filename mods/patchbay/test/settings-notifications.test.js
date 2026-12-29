import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, reset } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";
import { t } from "../lib/i18n.js";
import { SETTING_ROWS } from "../lib/find-settings.js";
import { DEFAULT_CONFIG } from "../lib/config.js";

const { notifications } = await import("../ui/settings-notifications.js");
const { rowKeyOf } = await import("../ui/controls.js");

function make(lang, pickSound) {
  const asked = [], saved = [], config = [];
  let pending = [];
  const cx = { stop_propagation() {}, notify() {}, spawn(f) { const p = f(cx); pending.push(p); return p; } };
  const ctx = { tk: tokens(true), t: (k, p) => t(lang, k, p), state: {}, home: "/Users/me",
    herdr: { sounds: { enabled: true, done: null, blocked: null } },
    pickSound: (title) => { asked.push(title); return pickSound(); },
    config: DEFAULT_CONFIG, save: (edit) => { config.push(JSON.parse(edit("{}\n"))); },
    saveHerdr: async (edit) => { saved.push(edit("{}\n")); return { ok: true }; } };
  const draw = () => { reset(); return notifications.render(ctx); };
  const settle = async () => { while (pending.length) { const n = pending; pending = []; await Promise.all(n); } };
  return { ctx, cx, asked, saved, config, draw, settle };
}

test("Choose… runs the system's picker in a task of its own, one at a time: a second Choose while it is open asks nothing", async () => {
  let answer;
  const m = make("en", () => new Promise((resolve) => { answer = resolve; }));
  m.draw();
  const choose = state.clicks["pb-notif-choose-done"];
  choose({}, m.cx);
  choose({}, m.cx);
  state.clicks["pb-notif-choose-blocked"]({}, m.cx);
  assert.equal(m.asked.length, 1);
  answer({ paths: ["/Users/me/ding.mp3"] });
  await m.settle();
  assert.equal(JSON.parse(m.saved[0]).sounds.done, "/Users/me/ding.mp3");
  m.draw();
  state.clicks["pb-notif-choose-done"]({}, m.cx);
  assert.equal(m.asked.length, 2, "free again once the picker answered");
});

test("a sound the picker could not give is said under its row in the window's language (its error is a locale key)", async () => {
  for (const lang of ["en", "ru"]) {
    const m = make(lang, async () => ({ paths: ["/Users/me/ding.wav"] }));
    m.draw();
    state.clicks["pb-notif-choose-blocked"]({}, m.cx);
    await m.settle();
    m.draw();
    assert.ok(state.texts.includes(t(lang, "settings.notif.err.mp3")), lang);
    assert.deepEqual(m.saved, []);
  }
});

test("the two sound rows carry their label keys, so Search everywhere finds them and Settings lands on them", () => {
  const keys = make("en", () => null).draw().map(rowKeyOf);
  const indexed = new Map(SETTING_ROWS).get("notifications");
  for (const key of ["settings.notif.blocked", "settings.notif.done"]) {
    assert.ok(keys.includes(key), key);
    assert.ok(indexed.includes(key), key);
  }
  assert.deepEqual(indexed.filter((k) => keys.includes(k)), keys.filter((k) => indexed.includes(k)), "the index follows the drawn order");
});

test("pop-up notifications: how long a card stays and whether repeats merge go to the config's notices", () => {
  const m = make("ru", () => null);
  m.draw();
  state.clicks["pb-notif-keep-0"]({}, m.cx);
  state.clicks["pb-notif-merge"]({}, m.cx);
  assert.deepEqual(m.config, [{ notices: { keep: 0 } }, { notices: { merge: false } }]);
});
