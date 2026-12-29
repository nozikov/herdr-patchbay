import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, reset } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";
import { t } from "../lib/i18n.js";
import { SECTION_IDS, UNDO_STALE } from "../lib/settings.js";
import { parseConfig } from "../lib/config.js";

const { SECTIONS, settingsView, runReset, runUndo, loadingSections } = await import("../ui/settings.js");
const { rowKeyOf, settingRow } = await import("../ui/controls.js");
const { div } = await import("gpui-kit");
const tk = tokens(false);
const cx = { stop_propagation() {}, notify() {} };
const ctxFor = (lang) => ({ tk, t: (k, p) => t(lang, k, p), config: parseConfig("{}", "/h"), raw: "{}", save: async () => ({ ok: true }),
  saveHerdr: async () => ({ ok: true }), run: () => null, props: {}, state: {}, herdr: { appearance: "dark", sounds: { enabled: true, done: null, blocked: null } }, home: "/h", keys: () => [], keysFile: "/h/keys.json", openFile() {}, sidebar: { px: 288 },
  setSidebarWidth() {}, close() {} });
const ready = (s, ctx) => { s.init?.(ctx); return ctx; };

test("ten sections, trackers after worlds, secrets after trackers, coordinator after chat, starts after coordinator, before shortcuts, each with a title in en and ru", () => {
  assert.deepEqual(SECTIONS.map((s) => s.id), ["general", "sidebar", "worlds", "trackers", "secrets", "notifications", "chat", "coordinator", "starts", "shortcuts"]);
  assert.deepEqual(SECTION_IDS, SECTIONS.map((s) => s.id));
  for (const lang of ["en", "ru"]) {
    for (const s of SECTIONS) {
      const title = s.title((k) => t(lang, k));
      assert.ok(title && !title.startsWith("settings."), `${lang} ${s.id}: ${title}`);
    }
  }
  assert.equal(SECTIONS[2].title((k) => t("en", k)), "Worlds & projects");
  assert.notEqual(t("ru", "settings.section.general"), t("en", "settings.section.general"));
});

test("Shortcuts and Secrets (nothing of either in config) have no reset; the others reset through lib/settings.js resetSection", () => {
  const NO_RESET = new Set(["shortcuts", "secrets"]);
  for (const s of SECTIONS) assert.equal(typeof s.reset, NO_RESET.has(s.id) ? "undefined" : "function", s.id);
  const raw = '{\n  "language": "ru",\n  "worlds": []\n}\n';
  assert.equal(SECTIONS[0].reset(raw), '{\n  "worlds": []\n}\n');
});

test("each section's body starts with its first group's heading", () => {
  const FIRST = { general: "settings.general.appearance", sidebar: "settings.sidebar.start", worlds: "settings.worlds.worlds", trackers: "settings.trackers.sources", secrets: "settings.secrets.tab.list",
    notifications: "settings.notif.sounds", chat: "settings.chat.view", coordinator: "settings.co.launch", starts: "settings.st.rules", shortcuts: "settings.keys.group.navigation" };
  for (const s of SECTIONS) {
    reset();
    const out = s.render(ready(s, ctxFor("en")));
    assert.ok(Array.isArray(out), s.id);
    assert.ok(FIRST[s.id], `${s.id}: no first group named`);
    assert.equal(state.texts[0], t("en", FIRST[s.id]), s.id);
  }
});

function draw(current, status = null, lang = "en") {
  reset();
  const ev = [];
  settingsView({ sections: SECTIONS, current, ctx: ready(SECTIONS.find((s) => s.id === current), ctxFor(lang)), status }, tk, (k, p) => t(lang, k, p), {
    pick: (id) => ev.push(`pick:${id}`), reset: () => ev.push("reset"), openConfig: () => ev.push("open"), close: () => ev.push("close"),
  });
  return ev;
}

test("the window: title, the left list, the body, the bottom bar", () => {
  const ev = draw("sidebar");
  for (const id of SECTION_IDS) assert.ok(state.ids.includes(`pb-set-nav-${id}`), id);
  for (const key of ["settings.title", "settings.applied", "settings.reset", "settings.open", "settings.section.sidebar"]) {
    assert.ok(state.texts.includes(t("en", key)), key);
  }
  assert.ok(state.ids.includes("pb-set-body"));
  state.clicks["pb-set-nav-chat"]({}, cx);
  state.clicks["pb-set-reset"]({}, cx);
  state.clicks["pb-set-open"]({}, cx);
  state.clicks["pb-set-x"]({}, cx);
  assert.deepEqual(ev, ["pick:chat", "reset", "open", "close"]);
  assert.equal(state.keyDown.length, 0, "Esc is Herdr's: it closes the top dialog");
});

test("on Shortcuts, Reset section is off; a status line replaces the applied note", () => {
  draw("shortcuts", { text: "disk full", error: true });
  assert.equal(state.clicks["pb-set-reset"], undefined);
  assert.ok(state.texts.includes("disk full"));
  assert.ok(!state.texts.includes(t("en", "settings.applied")));
});

test("in Russian every visible text is from the ru dictionary", () => {
  draw("general", null, "ru");
  assert.ok(state.texts.includes(t("ru", "settings.title")));
  assert.ok(state.texts.includes(t("ru", "settings.section.worlds")));
  assert.ok(!state.texts.some((x) => x.startsWith("settings.")));
});

test("the list's foot: «Herdr settings» closes the window and opens Herdr's own, from any section", () => {
  for (const current of ["general", "chat"]) {
    reset();
    const calls = [];
    const ctx = { ...ctxFor("en"), close: () => calls.push("close"), run: (...a) => calls.push(a) };
    settingsView({ sections: SECTIONS, current, ctx: ready(SECTIONS.find((s) => s.id === current), ctx), status: null }, tk,
      (k, p) => t("en", k, p), { pick() {}, reset() {}, openConfig() {}, close() {} });
    assert.ok(state.texts.includes(t("en", "settings.herdr.open")), current);
    state.clicks["pb-set-nav-herdr"]({}, cx);
    assert.deepEqual(calls, ["close", ["app.settings", undefined]], current);
  }
});

const resetCtx = (result) => {
  const saved = [];
  return { saved, save: async (edit) => { saved.push(edit("BEFORE")); return result; } };
};

test("runReset: null without a reset or when config.json was not written (then nothing outside it is reset either); the config part only when its text changed; afterReset's data as extra", async () => {
  assert.equal(await runReset({}, resetCtx({ ok: true }), cx), null);
  const reset1 = { reset: () => "AFTER" };
  assert.equal(await runReset(reset1, resetCtx({ ok: false, error: "x" }), cx), null);
  const outside = [];
  const failed = { reset: () => "AFTER", afterReset: async () => { outside.push(1); return { width: 300 }; } };
  assert.equal(await runReset(failed, resetCtx({ ok: false, error: "x" }), cx), null);
  assert.deepEqual(outside, [], "a failed config.json write resets nothing outside it");
  assert.equal(await runReset(reset1, resetCtx({ ok: true, changed: false, text: "BEFORE" }), cx), null);
  const ctx = resetCtx({ ok: true, changed: true, text: "AFTER" });
  assert.deepEqual(await runReset(reset1, ctx, cx), { config: { before: "BEFORE", after: "AFTER" }, extra: null });
  assert.deepEqual(ctx.saved, ["AFTER"]);
  const withExtra = { reset: () => "BEFORE", afterReset: async () => ({ width: 300 }) };
  assert.deepEqual(await runReset(withExtra, resetCtx({ ok: true, changed: false }), cx), { config: null, extra: { width: 300 } });
});

test("runUndo: config.json back only while it is what the reset wrote, then the section's own part; without a config part { ok: true }", async () => {
  const parts = [];
  const section = { undoReset: async (_ctx, _cx, extra) => parts.push(extra) };
  const ctx = resetCtx({ ok: true });
  ctx.save = async (edit) => { ctx.saved.push(edit("AFTER")); assert.throws(() => edit("CHANGED"), { message: UNDO_STALE }); return { ok: true }; };
  assert.deepEqual(await runUndo(section, ctx, cx, { config: { before: "BEFORE", after: "AFTER" }, extra: { width: 300 } }), { ok: true });
  assert.deepEqual(ctx.saved, ["BEFORE"]);
  assert.deepEqual(parts, [{ width: 300 }]);
  assert.deepEqual(await runUndo({}, resetCtx(null), cx, { config: null, extra: { width: 1 } }), { ok: true });
});

test("loadingSections: while config.json is not read, every section shows only the one line given", () => {
  reset();
  const out = loadingSections(SECTIONS, tk, "Reading…");
  assert.deepEqual(out.map((s) => s.id), SECTIONS.map((s) => s.id));
  for (const s of out) assert.equal(s.render().length, 1);
  assert.equal(state.texts.filter((x) => x === "Reading…").length, SECTIONS.length);
});

function drawFound(current, row, lang = "en") {
  reset();
  const landed = [], scroll = { scroll_to_item() {} };
  const find = row;
  settingsView({ sections: SECTIONS, current, ctx: ready(SECTIONS.find((s) => s.id === current), ctxFor(lang)), status: null, find }, tk,
    (k, p) => t(lang, k, p), { pick() {}, reset() {}, openConfig() {}, close() {}, scroll, landed: (i) => landed.push(i) });
  return { landed, scroll, sels: state.calls.filter((c) => c[0] === "bg" && c[1] === tk.color.sel).length };
}

test("a row asked by Search everywhere: the body tracks the scroll handle, the row is drawn on sel and scrolled to (its index among the body's children, past the top spacer)", () => {
  const plain = drawFound("general", null);
  assert.deepEqual(plain.landed, []);
  const found = drawFound("general", "settings.general.density");
  assert.ok(state.calls.some((c) => c[0] === "track_scroll" && c[1] === found.scroll), "the body tracks the handle");
  assert.equal(found.sels, plain.sels + 1, "the row is on sel");
  const out = SECTIONS[0].render(ready(SECTIONS[0], ctxFor("en")));
  assert.deepEqual(found.landed, [out.findIndex((x) => rowKeyOf(x) === "settings.general.density") + 1]);
  assert.equal(found.landed[0], 5, "heading, language, theme, light: density is the fourth row, past the spacer");
});

test("a row the section cannot address opens the section at its top: nothing scrolled, nothing on sel", () => {
  const plain = drawFound("worlds", null);
  const lost = drawFound("worlds", "settings.worlds.folder");
  assert.deepEqual(lost.landed, []);
  assert.equal(lost.sels, plain.sels);
});

test("the row is found by its label key in any language; a row made without a key is known by its label", () => {
  assert.deepEqual(drawFound("general", "settings.general.density", "ru").landed, [5]);
  assert.deepEqual(drawFound("shortcuts", "settings.keys.find").landed.length, 1);
  assert.deepEqual(drawFound("trackers", "settings.trackers.first.review").landed.length, 1);
  assert.equal(rowKeyOf(settingRow("Plain", null, div(), tk)), "Plain");
});

test("the found row: inset by 8 inside the fill with the same 8 taken back outside, its separator drawn in sel; every body item keeps its height", () => {
  const plain = drawFound("general", null);
  const shrinkPlain = state.calls.filter((c) => c[0] === "flex_shrink_0").length;
  assert.ok(shrinkPlain >= SECTIONS[0].render(ready(SECTIONS[0], ctxFor("en"))).length, "every top-level item is flex_shrink_0");
  drawFound("general", "settings.general.density");
  const has = (name, value) => state.calls.some((c) => c[0] === name && c[1] === value);
  assert.ok(has("px", 8) && has("mx", -8), "label off the highlight's edge, row text where it was");
  assert.ok(has("border_color", tk.color.sel), "no separator line under the rounded corners");
  assert.ok(has("rounded", tk.size.r));
  assert.equal(plain.landed.length, 0);
});

test("chat: every installed browser has a switch, and a press saves the whole new choice", () => {
  reset();
  const saved = [], chat = SECTIONS.find((s) => s.id === "chat");
  const ctx = { ...ctxFor("en"), save: async (edit) => { saved.push(JSON.parse(edit("{}"))); }, browsers: [{ key: "safari", name: "Safari", icon: null }, { key: "arc", name: "Arc", icon: null }] };
  chat.render(ctx);
  state.clicks["pb-chat-browser-arc"]({}, cx);
  state.clicks["pb-chat-browser-safari"]({}, cx);
  assert.deepEqual(saved.map((c) => parseConfig(JSON.stringify(c), "/h").chat.linkBrowsers), [["safari", "dia", "chrome", "arc"], ["dia", "chrome"]]);
});
