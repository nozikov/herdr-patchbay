import "./stubs/hooks.mjs";
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { H, resetHost } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";
import { RAIL_BELOW } from "../lib/narrow.js";

const { newerAt, isRail, closeIfOpen, tok } = await import("../roles/shared.js");

beforeEach(() => resetHost());

test("newerAt checks the stamp's type first, so a missing request or one with a foreign at is refused", () => {
  assert.equal(newerAt({ at: 5 }, 4), true);
  assert.equal(newerAt({ at: 4 }, 4), false);
  assert.equal(newerAt(null, 0), false);
  assert.equal(newerAt({}, 0), false);
  assert.equal(newerAt({ at: "9" }, 0), false);
  assert.equal(newerAt({ at: 9 }, undefined), false, "a copy without a last stamp takes nothing");
});

test("isRail: the sidebar's width is in logical px, so it is scaled by the window's zoom before it is compared with RAIL_BELOW", () => {
  H.settings = { zoom: 2 };
  assert.equal(isRail(RAIL_BELOW * 2 - 2), true);
  assert.equal(isRail(RAIL_BELOW * 2), false);
  H.settings = {};
  assert.equal(isRail(RAIL_BELOW - 1), true, "no zoom: 1");
  assert.equal(isRail(0), false, "not measured yet: no rail");
});

test("closeIfOpen closes the popup only while its close is not posted yet, forgets the field either way, and says it was open, so an opener asked again only closes it", () => {
  const view = { popup: "ov1" };
  assert.equal(closeIfOpen(view, "popup", "k.closed"), true);
  assert.deepEqual(H.closed, ["ov1"]);
  assert.equal(view.popup, null);
  view.popup = "ov2";
  H.shared["k.closed"] = { id: "ov2" };
  assert.equal(closeIfOpen(view, "popup", "k.closed"), false);
  assert.deepEqual(H.closed, ["ov1"]);
  assert.equal(view.popup, null);
  assert.equal(closeIfOpen(view, "popup", "k.closed"), false, "nothing opened");
});

test("tok's light palette follows the light theme Herdr shows (settings().theme_light), read at every call", () => {
  H.settings = { theme_light: "patchbay-light" };
  assert.deepEqual(tok(false, "comfortable").color, tokens(false, "comfortable", "warm").color);
  H.settings = { theme_light: "patchbay-light-neutral" };
  assert.deepEqual(tok(false, "comfortable").color, tokens(false, "comfortable", "neutral").color);
  assert.notDeepEqual(tokens(false, "comfortable", "warm").color, tokens(false, "comfortable", "neutral").color);
});
