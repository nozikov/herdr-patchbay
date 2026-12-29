import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, reset } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";
import { t } from "../lib/i18n.js";

const { brandView } = await import("../ui/brand.js");
const tk = tokens(true);
const draw = (m) => {
  reset();
  const log = [];
  brandView(m, tk, (k) => t("en", k), { jump: () => log.push("jump"), toggle: () => log.push("toggle") });
  return log;
};
const has = (...call) => state.calls.some((x) => x.length === call.length && x.every((v, i) => v === call[i]));

test("wide: the logo is the fold button (one button both ways, as in the rail), Herdr, the search on the right; no separate sidebar button", () => {
  const log = draw({ rail: false, mac: false });
  assert.deepEqual(state.texts, ["Herdr"]);
  assert.deepEqual(state.images, ["frame/welcome/herdr.png"]);
  assert.ok(has("pl", 10) && has("pr", 10) && has("size", tk.size.tile), "the logo keeps x 14 inside its tile-sized button");
  state.clicks["pb-brand-jump"]({}, {});
  state.clicks["pb-brand-toggle"]({}, {});
  assert.deepEqual(log, ["jump", "toggle"]);
  assert.ok(state.svgs.some((p) => p.endsWith("/search.svg")) && !state.svgs.some((p) => p.endsWith("/sidebar.svg")));
  assert.ok(has("tooltip", t("en", "brand.find")) && has("tooltip", t("en", "brand.sidebar")));
});

test("a click on a button does not start a window drag (the title block is the window's drag handle)", () => {
  draw({ rail: false, mac: false });
  let stopped = 0;
  for (const id of ["pb-brand-jump", "pb-brand-toggle"]) state.mouse[id].left({}, { stop_propagation: () => stopped++ });
  assert.equal(stopped, 2);
});

test("wide on macOS the logo stands at 76, past the traffic lights; elsewhere at 14 (its button starts 4 earlier)", () => {
  draw({ rail: false, mac: true });
  assert.ok(has("pl", 72));
  draw({ rail: false, mac: false });
  assert.ok(has("pl", 10) && !has("pl", 72));
});

test("a rail on macOS: neither text nor buttons, as the traffic lights fill the row", () => {
  draw({ rail: true, mac: true });
  assert.deepEqual(state.texts, []);
  assert.equal(state.clicks["pb-brand-jump"], undefined);
  assert.equal(state.clicks["pb-brand-toggle"], undefined);
});

test("a rail elsewhere: the Herdr logo alone, centred on the tiles' axis in a tile-sized box, and it unfolds the panel", () => {
  const log = draw({ rail: true, mac: false });
  assert.deepEqual(state.texts, []);
  assert.deepEqual(state.images, ["frame/welcome/herdr.png"]);
  assert.equal(state.clicks["pb-brand-jump"], undefined);
  assert.ok(has("justify_center") && has("size", tk.size.tile) && has("tooltip", t("en", "brand.sidebar")));
  state.clicks["pb-brand-toggle"]({}, {});
  assert.deepEqual(log, ["toggle"]);
});
