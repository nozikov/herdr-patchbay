import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, reset } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";
import { t } from "../lib/i18n.js";
import { parseConfig } from "../lib/config.js";

const { general } = await import("../ui/settings-general.js");
const cx = { stop_propagation() {}, notify() {} };
const RAW = '{\n  "language": "en",\n  "worlds": []\n}\n';
const HERDR = '{\n  "zoom": 1,\n  "appearance": "dark"\n}\n';
const HERDR_LIGHT = '{\n  "zoom": 1,\n  "appearance": "light"\n}\n';

function make(lang = "en", over = {}) {
  const calls = [];
  const ctx = {
    tk: tokens(true), t: (k, p) => t(lang, k, p), config: parseConfig(RAW, "/h"), raw: RAW, props: {}, state: {},
    herdr: { appearance: "dark" }, sidebar: { px: 288 },
    save: (edit) => { calls.push(["save", edit(RAW)]); return Promise.resolve({ ok: true }); },
    saveHerdr: (edit) => { calls.push(["herdr", edit(HERDR)]); return Promise.resolve({ ok: true }); },
    setSidebarWidth: (px) => calls.push(["width", px]),
    run: (name, args) => calls.push(["run", name, args]),
    close: () => calls.push(["close"]),
    ...over,
  };
  general.init(ctx);
  return { ctx, calls };
}
const draw = (ctx) => { reset(); return general.render(ctx); };

test("General: the heading first, then every row in the window's language; ids for each control", () => {
  for (const lang of ["en", "ru"]) {
    const { ctx } = make(lang);
    const out = draw(ctx);
    assert.ok(Array.isArray(out));
    assert.equal(state.texts[0], t(lang, "settings.general.appearance"));
    for (const k of ["settings.general.language", "settings.general.theme", "settings.general.theme.sub", "settings.general.density",
      "settings.general.width", "settings.general.launch"]) {
      assert.ok(state.texts.includes(t(lang, k)), `${lang} ${k}`);
    }
    assert.ok(!state.texts.some((x) => x.startsWith("settings.")), lang);
  }
});

test("Language and density write config.json; Theme writes Herdr's appearance only", () => {
  const { ctx, calls } = make();
  draw(ctx);
  state.clicks["pb-gen-lang-ru"]({}, cx);
  state.clicks["pb-gen-density-compact"]({}, cx);
  state.clicks["pb-gen-theme-light"]({}, cx);
  state.clicks["pb-gen-theme-system"]({}, cx);
  assert.deepEqual(calls.map((c) => c[0]), ["save", "save", "herdr", "herdr"]);
  assert.equal(JSON.parse(calls[0][1]).language, "ru");
  assert.equal(JSON.parse(calls[1][1]).density, "compact");
  assert.equal(calls[2][1], '{\n  "zoom": 1,\n  "appearance": "light"\n}\n');
  assert.equal(calls[3][1], '{\n  "zoom": 1\n}\n');
  assert.equal(state.clicks["pb-gen-theme-dark"], undefined, "the current one");
});

test("Open on launch: the list opens, a pick writes startup and closes it", () => {
  const { ctx, calls } = make();
  draw(ctx);
  assert.ok(!state.ids.includes("pb-gen-launch-waiting"));
  state.clicks["pb-gen-launch"]({}, cx);
  draw(ctx);
  state.clicks["pb-gen-launch-waiting"]({}, cx);
  assert.equal(JSON.parse(calls[0][1]).startup, "waiting");
  draw(ctx);
  assert.ok(!state.ids.includes("pb-gen-launch-waiting"), "closed after the pick");
});

test("Sidebar width: Enter or leaving the field applies the clamped number; junk puts the width back", () => {
  const values = [];
  const { ctx, calls } = make();
  const input = ctx.state.inputs.width;
  input.value = () => "9999";
  input.set_value = (v) => values.push(v);
  input.fire("focus");
  draw(ctx);
  assert.deepEqual(values, [], "being typed in: render leaves the text alone");
  input.fire("submit");
  assert.deepEqual(calls, [["width", 480]]);
  assert.deepEqual(values, ["480"]);
  input.value = () => "abc";
  input.fire("blur");
  assert.deepEqual(calls, [["width", 480]]);
  assert.deepEqual(values, ["480", "288"]);
});

test("Reset General: the config keys go, appearance back to dark, the width to 288; undoReset puts them back", async () => {
  const { ctx, calls } = make("en", { sidebar: { px: 300 },
    saveHerdr: (edit) => { const text = edit(HERDR_LIGHT); calls.push(["herdr", text]); return Promise.resolve({ ok: true, changed: true, text }); } });
  assert.equal(general.reset('{\n  "language": "ru",\n  "density": "compact",\n  "startup": "last",\n  "worlds": []\n}\n'),
    '{\n  "worlds": []\n}\n');
  const undo = await general.afterReset(ctx, cx);
  assert.deepEqual(calls.map((c) => c[0]), ["herdr", "width"]);
  assert.equal(JSON.parse(calls[0][1]).appearance, "dark");
  assert.equal(calls[1][1], 288);
  assert.deepEqual(undo, { width: 300, herdr: { before: HERDR_LIGHT, after: calls[0][1] } });
  calls.length = 0;
  ctx.saveHerdr = (edit) => { calls.push(["herdr", edit(undo.herdr.after)]); return Promise.resolve({ ok: true }); };
  await general.undoReset(ctx, cx, undo);
  assert.deepEqual(calls, [["herdr", HERDR_LIGHT], ["width", 300]]);
});

test("Reset General with the width at 288 and Herdr refusing: no resize, nothing of Herdr's to undo", async () => {
  const { ctx, calls } = make("en", { saveHerdr: () => Promise.resolve({ ok: false, error: "x" }) });
  assert.deepEqual(await general.afterReset(ctx, cx), { width: 288 });
  assert.deepEqual(calls, []);
});

test("the width field shows the sidebar's width now (a drag, the rail, a reset) unless it is being typed in", () => {
  const { ctx } = make();
  const input = ctx.state.inputs.width;
  ctx.sidebar = { px: 300 };
  draw(ctx);
  assert.equal(input.value(), "300");
  input.fire("focus");
  input.set_value("31");
  ctx.sidebar = { px: 320 };
  draw(ctx);
  assert.equal(input.value(), "31");
});

test("the width field's handlers, bound once in init, act on the latest drawing's ctx (applyWidth is set at each drawing)", () => {
  const first = [], second = [];
  const { ctx } = make("en", { setSidebarWidth: (px) => first.push(px) });
  draw(ctx);
  const input = ctx.state.inputs.width;
  const later = { ...ctx, sidebar: { px: 200 }, setSidebarWidth: (px) => second.push(px) };
  draw(later);
  input.fire("focus");
  input.set_value("250");
  input.fire("submit");
  assert.deepEqual(first, []);
  assert.deepEqual(second, [250]);
});
