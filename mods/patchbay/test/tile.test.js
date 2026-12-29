import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, reset } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";
import { buildStatus } from "../lib/tree.js";
import { tr, CFG, S, UI, handlers, LANG } from "./sidebar-kit.mjs";

const { tile } = await import("../ui/signal.js");
const { sidebarView } = await import("../ui/sidebar.js");
const GLYPH = "icons/claude.svg";
const has = (...call) => state.calls.some((x) => x.length === call.length && x.every((v, i) => v === call[i]));

test("a tile is a size.tile square, radius tileR, filled by the state's tint, with the glyph in the state's colour", () => {
  for (const tk of [tokens(true), tokens(false)]) {
    const c = tk.color;
    const looks = { waiting: [tk.tint.wait, c.wait], working: [tk.tint.pad, c.run], done: [tk.tint.halo(c.done), c.done], idle: [c.raise, c.fg3] };
    for (const [st, [bg, fg]] of Object.entries(looks)) {
      reset();
      tile(st, tk, GLYPH);
      assert.ok(has("size", tk.size.tile) && has("rounded", tk.size.tileR) && has("bg", bg), st);
      assert.ok(has("text_color", fg) && state.svgs.includes(GLYPH), st);
    }
  }
});

test("a working tile's glyph hops in steps, a waiting one pulses; no glyph falls back to the dot signal", () => {
  const tk = tokens(true);
  reset();
  tile("working", tk, GLYPH, "tile-a");
  assert.ok(state.calls.some((x) => x[0] === "frames" && x[2] === 175));
  assert.ok(!state.calls.some((x) => x[0] === "loop"));
  reset();
  tile("waiting", tk, GLYPH, "tile-b");
  assert.ok(state.calls.some((x) => x[0] === "loop" && x[1] === "opacity"));
  reset();
  tile("done", tk, null);
  assert.ok(has("size", tk.size.tile) && state.svgs.length === 0 && !has("rounded", tk.size.tileR), "no glyph: the dot in a tile-wide cell, names stay aligned");
});

test("Status rows draw tiles and stay row2 high in both densities", () => {
  for (const density of ["normal", "compact"]) {
    const tk = tokens(true, density);
    reset();
    const ss = [S("d", "done", 1, { program: { key: "claude", icon: GLYPH } })];
    sidebarView({ tab: "status", waiting: 0, worlds: [], status: buildStatus(ss, CFG, { t: tr }) }, UI, tk, LANG, handlers());
    assert.ok(has("size", tk.size.tile), density);
    const i = state.calls.findIndex((x) => x[0] === "id" && x[1] === "pb-st-d");
    assert.deepEqual(state.calls[i + 1], ["h", tk.size.row2], density);
  }
});
