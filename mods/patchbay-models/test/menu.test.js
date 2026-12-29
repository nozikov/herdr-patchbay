import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { state, resetHost, tree } from "./stubs/ui.mjs";
import { MENU } from "../../patchbay-chat/models-menu.js";

const { default: ModelMenu } = await import("../main.js");

const OPUS = { id: "opus", name: "Opus", efforts: ["low", "high"], defaultEffort: "high" };
const HAIKU = { id: "haiku", name: "Haiku", efforts: [] };
const COLOR = { fg: "#fff", fg2: "#ccc", fg3: "#999", sel: "#123", raise: "#333", panel: "#111", line: "#222", btn: "#00f", accFg: "#fff" };

function chatProps(over = {}) {
  return {
    addr: "t1",
    current: { model: "opus", effort: "high" },
    menu: { agent: "claude", name: "Claude", models: [OPUS, HAIKU] },
    text: { head: "Model", reasoning: "Reasoning", restart: "Restart with {what}", switch: "Switch to {what}", levels: { low: "Low", high: "High" } },
    color: COLOR,
    size: { r: 8, row: 30 },
    height: 260,
    overlay: "ov1",
    ...over,
  };
}

function menu(p, sel = {}) {
  const was = { model: p.current?.model ?? null, effort: p.current?.effort ?? null };
  return Object.assign(Object.create(ModelMenu.prototype), { p, was, sel: { ...was, ...sel }, handle: null });
}

const ids = (t, out = []) => {
  if (Array.isArray(t)) { for (const x of t) ids(x, out); return out; }
  if (!t || typeof t !== "object" || !t.c) return out;
  for (const [m, ...args] of t.c) { if (m === "id") out.push(args[0]); else ids(args, out); }
  ids(t.a, out);
  return out;
};
const texts = (t) => JSON.stringify(t);

beforeEach(() => resetHost());

test("the menu's sizes are the ones the chat counts the overlay's height with (patchbay-chat models-menu.js MENU)", () => {
  const source = readFileSync(new URL("../main.js", import.meta.url), "utf8");
  const line = source.match(/^const W = .*;$/m)[0];
  const sizes = Object.fromEntries([...line.matchAll(/(\w+) = (\d+)/g)].map(([, k, v]) => [k, Number(v)]));
  assert.deepEqual(Object.keys(sizes), ["W", "HEAD", "ROW", "SEP", "SEG", "FOOT"]);
  for (const [k, v] of Object.entries(sizes)) assert.equal(v, MENU[k], k);
});

test("opened without the chat's props, as herdr-app check opens it, the menu draws only its empty area", () => {
  const drawn = tree(menu({}).render());
  assert.deepEqual(ids(drawn), ["pb-model-area"]);
  assert.equal(drawn.c.some(([m]) => m === "child"), false);
});

test("a model with no reasoning levels (Haiku) has no Reasoning section", () => {
  assert.ok(texts(tree(menu(chatProps()).render())).includes('"Reasoning"'));
  const haiku = tree(menu(chatProps(), { model: "haiku", effort: null }).render());
  assert.equal(texts(haiku).includes('"Reasoning"'), false);
  assert.equal(ids(haiku).some((id) => id.startsWith("pb-level-")), false);
});

test("the overlay is as tall as the menu at its tallest and the menu sits at its bottom, just above the model button", () => {
  const drawn = tree(menu(chatProps()).render());
  assert.ok(drawn.c.some(([m, v]) => m === "h" && v === 260));
  assert.ok(drawn.c.some(([m]) => m === "justify_end"));
  assert.equal(ids(drawn.c.find(([m]) => m === "child")[1])[0], "pb-model-menu");
});

test("models with a provider are grouped under its label and the list scrolls at its capped height", () => {
  const models = [
    { id: "x1", name: "X One", provider: "alpha", efforts: [] },
    { id: "x2", name: "X Two", provider: "alpha", efforts: [] },
    { id: "y1", name: "Y One", provider: "beta", efforts: [] },
  ];
  const json = texts(tree(menu(chatProps({ menu: { agent: "pi", name: "Pi", models } })).render()));
  assert.ok(json.includes('"alpha"') && json.includes('"beta"'), "provider labels");
  assert.ok(json.includes('"overflow_y_scrollbar"') && json.includes('"flex_1"') && json.includes('"min_h"'), "the list scrolls");
  assert.ok(json.includes('"pb-model-list"'));
});

test("a live-switching agent's button says Switch, the rest keep Restart", () => {
  const live = texts(tree(menu(chatProps({ live: true }), { model: "haiku", effort: null }).render()));
  assert.ok(live.includes("Switch to"));
  const restart = texts(tree(menu(chatProps(), { model: "haiku", effort: null }).render()));
  assert.ok(restart.includes("Restart with"));
  const models = [OPUS, { ...HAIKU, restarts: true }];
  const mixed = texts(tree(menu(chatProps({ live: true, menu: { agent: "claude", name: "Claude", models } }), { model: "haiku", effort: null }).render()));
  assert.ok(mixed.includes("Restart with"), "a model the agent cannot take while it runs says so on the button");
});

test("only a choice that differs from what runs shows Restart, which posts the pick for the chat that shows the agent and closes the popup", () => {
  assert.equal(ids(tree(menu(chatProps()).render())).includes("pb-model-restart"), false);
  const m = menu(chatProps(), { effort: "low" });
  assert.ok(ids(tree(m.render())).includes("pb-model-restart"));
  m.restart();
  const req = state.shared["patchbay.chat.restartreq"];
  assert.deepEqual({ ...req, at: 0 }, { addr: "t1", at: 0, pick: { model: "opus", effort: "low" } });
  assert.deepEqual(state.closed, ["ov1"]);
});
