import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, reset } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";
import { t } from "../lib/i18n.js";
import { parseConfig } from "../lib/config.js";

const { sidebar } = await import("../ui/settings-sidebar.js");
const { SECTIONS } = await import("../ui/settings.js");
const cx = { stop_propagation() {}, notify() {} };
const RAW = '{\n  "language": "en",\n  "sidebar": {\n    "mine": true\n  },\n  "worlds": []\n}\n';

function make(raw = RAW, lang = "en") {
  const calls = [];
  const ctx = { tk: tokens(true), t: (k, p) => t(lang, k, p), config: parseConfig(raw, "/h"), raw, props: {}, state: {},
    save: (edit) => { calls.push(edit(raw)); return Promise.resolve({ ok: true }); } };
  return { ctx, calls };
}
const draw = (ctx) => { reset(); return sidebar.render(ctx); };
const sb = (text) => JSON.parse(text).sidebar;

test("Sidebar is the window's second section; every row in the window's language", () => {
  assert.equal(SECTIONS[1], sidebar);
  for (const lang of ["en", "ru"]) {
    const { ctx } = make(RAW, lang);
    draw(ctx);
    assert.ok(state.texts.includes(t(lang, "settings.sidebar.startTab")), lang);
    for (const k of ["settings.sidebar.startTab.sub", "settings.sidebar.queue", "settings.startTab.last", "settings.sidebar.previews", "settings.sidebar.order",
      "settings.sidebar.highlight", "settings.sidebar.highlight.sub", "settings.sidebar.grouping", "settings.sidebar.expand"]) {
      assert.ok(state.texts.includes(t(lang, k)), `${lang} ${k}`);
    }
    assert.ok(!state.texts.some((x) => x.startsWith("settings.")), lang);
    assert.ok(!state.texts.includes(t(lang, "settings.sidebar.sections")) && !state.texts.includes(t(lang, "settings.sidebar.rows")), "removed rows");
  }
});

test("each control writes its key under sidebar; the owner's own keys there stay", () => {
  const { ctx, calls } = make();
  draw(ctx);
  state.clicks["pb-sb-order-newest"]({}, cx);
  state.clicks["pb-sb-grouping-never"]({}, cx);
  state.clicks["pb-sb-previews"]({}, cx);
  state.clicks["pb-sb-highlight"]({}, cx);
  state.clicks["pb-sb-expand"]({}, cx);
  assert.deepEqual(calls.map(sb), [{ mine: true, queueOrder: "newest" }, { mine: true, grouping: "never" },
    { mine: true, hidePreviews: true }, { mine: true, highlightUntilOpened: false }, { mine: true, expandOnlyCurrent: false }]);
});

test("Start tab: a select with four options; the pick is written, the list closes", () => {
  const { ctx, calls } = make();
  ctx.state = {};
  draw(ctx);
  assert.equal(state.clicks["pb-sb-start-status"], undefined, "closed: no options yet");
  state.clicks["pb-sb-start"]({}, cx);
  assert.equal(ctx.state.list, "start");
  draw(ctx);
  assert.deepEqual(["last", "worlds", "status"].map((v) => typeof state.clicks[`pb-sb-start-${v}`]), ["function", "function", "function"]);
  assert.equal(state.clicks["pb-sb-start-agents"], undefined);
  for (const lang of ["en", "ru"]) {
    for (const v of ["last", "worlds", "status"]) {
      assert.notEqual(t(lang, `settings.startTab.${v}`), `settings.startTab.${v}`, `${lang} ${v}`);
    }
  }
  state.clicks["pb-sb-start-status"]({}, cx);
  assert.deepEqual(sb(calls[0]), { mine: true, startTab: "status" });
  assert.equal(ctx.state.list, null);
});

test("Reset Sidebar: its schema keys go, the owner's own stay", () => {
  const raw = '{\n  "sidebar": {\n    "mine": 1,\n    "startTab": "status",\n    "hidePreviews": true\n  },\n  "language": "ru"\n}\n';
  assert.equal(sidebar.reset(raw), '{\n  "sidebar": {\n    "mine": 1\n  },\n  "language": "ru"\n}\n');
});
