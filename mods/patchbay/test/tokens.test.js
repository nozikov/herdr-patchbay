import { test } from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { tokens, oklchToHex } from "../lib/tokens.js";

function rgb(hex) {
  assert.match(hex, /^#[0-9a-f]{6}$/);
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}
function lin(v) {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}
function wcagRelativeLuminance(hex) {
  const [r, g, b] = rgb(hex).map(lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function cieLStar(hex) {
  const y = wcagRelativeLuminance(hex);
  return y > 216 / 24389 ? 116 * Math.cbrt(y) - 16 : (24389 / 27) * y;
}
function contrast(a, b) {
  const [x, y] = [wcagRelativeLuminance(a), wcagRelativeLuminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

test("oklchToHex: hue 250 is blue", () => {
  const [r, g, b] = rgb(oklchToHex(0.62, 0.16, 250));
  assert.ok(b > r && b > g, `${r},${g},${b}`);
});

test("oklchToHex: white, black and grey", () => {
  assert.equal(oklchToHex(1, 0, 0), "#ffffff");
  assert.equal(oklchToHex(0, 0, 0), "#000000");
  const [r, g, b] = rgb(oklchToHex(0.6, 0, 0));
  assert.ok(r === g && g === b);
});

function oklchByOttossonsInverseMatrices(hex) {
  const [r, g, b] = rgb(hex).map(lin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { L, C: Math.hypot(A, B), H: ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360 };
}

test("oklchToHex: an out-of-sRGB colour keeps its L and H and loses chroma only until it fits (a channel ends at the sRGB edge)", () => {
  for (const [l, c, h] of [[0.9, 0.4, 140], [0.3, 0.4, 20], [0.62, 0.16, 210]]) {
    const hex = oklchToHex(l, c, h);
    assert.match(hex, /^#[0-9a-f]{6}$/);
    const got = oklchByOttossonsInverseMatrices(hex);
    assert.ok(got.C < c - 0.005, `${l},${c},${h} -> ${hex} C=${got.C.toFixed(3)}`);
    assert.ok(Math.abs(got.L - l) < 0.01, `${l},${c},${h} -> ${hex} L=${got.L.toFixed(3)}`);
    assert.ok(Math.abs(got.H - h) < 2, `${l},${c},${h} -> ${hex} H=${got.H.toFixed(1)}`);
    assert.ok(rgb(hex).some((v) => v === 0 || v === 255), `${l},${c},${h} -> ${hex} is inside the edge`);
  }
});

test("oklchToHex: Björn Ottosson's OKLab matrices, so an in-gamut colour read back through their inverse keeps its chroma", () => {
  const got = oklchByOttossonsInverseMatrices(oklchToHex(0.62, 0.16, 250));
  assert.ok(Math.abs(got.C - 0.16) < 0.005, `C=${got.C.toFixed(3)}`);
});

test("channels share one lightness, only the hue changes: each L* is within 3 of the grey at the same oklch L (pairwise the spread is ~3.7, as OKLab L is not CIE L*)", () => {
  for (const [dark, l] of [[false, 0.52], [true, 0.74]]) {
    const target = cieLStar(oklchToHex(l, 0, 0));
    const ls = [305, 250, 210, 335].map((h) => cieLStar(tokens(dark).channel(h)));
    for (const v of ls) assert.ok(Math.abs(v - target) <= 3, `dark=${dark} target=${target.toFixed(1)} L*=${ls.map((x) => x.toFixed(1))}`);
  }
});

test("fg3 values", () => {
  assert.equal(tokens(false).color.fg3, "#6c6b66");
  assert.equal(tokens(true).color.fg3, "#8b8f97");
});

test("fg3 on panel has WCAG contrast >= 4.5 in both themes", () => {
  for (const dark of [false, true]) {
    const c = tokens(dark).color;
    assert.ok(contrast(c.fg3, c.panel) >= 4.5, `dark=${dark} ${contrast(c.fg3, c.panel)}`);
  }
});

test("block: the panel's value in both light palettes, a step above side in the dark one; texts and statuses read on it", () => {
  assert.equal(tokens(false).color.block, tokens(false).color.panel);
  assert.equal(tokens(false, "normal", "neutral").color.block, tokens(false, "normal", "neutral").color.panel);
  assert.equal(tokens(true).color.block, "#33353a");
  assert.equal(tokens(false).color.blockQuiet, tokens(false).color.fg3);
  assert.equal(tokens(false, "normal", "neutral").color.blockQuiet, tokens(false, "normal", "neutral").color.fg3);
  assert.equal(tokens(true).color.blockQuiet, "#9c9fa7");
  assert.ok(contrast(tokens(true).color.fg3, tokens(true).color.block) < 4.5);
  assert.ok(contrast(tokens(true).color.blockQuiet, tokens(true).color.block) >= 4.5);
  assert.ok(contrast(tokens(true).color.blockQuiet, tokens(true).color.block) < contrast(tokens(true).color.fg2, tokens(true).color.block));
  const readable = [[false, "warm", ["fg", "fg2", "fg3", "blockQuiet"]], [false, "neutral", ["fg", "fg2", "fg3", "blockQuiet", "wait", "run", "done"]], [true, "warm", ["fg", "fg2", "blockQuiet", "run"]]];
  for (const [dark, light, keys] of readable) {
    const c = tokens(dark, "normal", light).color;
    for (const k of keys) assert.ok(contrast(c[k], c.block) >= 4.5, `${k} on block dark=${dark} ${contrast(c[k], c.block)}`);
  }
});

test("sizes and color keys", () => {
  const t = tokens(true);
  assert.deepEqual(t.size, { row: 30, row2: 46, dense: 24, head: 36, status: 24, sidebar: 288, icon: 16, glyph: 14, pad: 20, r: 8, rBox: 10, led: 8, live: 20, tile: 28, tileR: 7 });
  for (const dark of [false, true]) {
    const keys = Object.keys(tokens(dark).color).sort();
    assert.deepEqual(keys, ["acc", "accFg", "block", "blockQuiet", "btn", "canvas", "done", "fg", "fg2", "fg3", "line", "lineSoft", "panel", "raise", "run", "sel", "side", "star", "unread", "wait"]);
    for (const v of Object.values(tokens(dark).color)) assert.match(v, /^#[0-9a-f]{6}$/);
  }
});

test("line-soft and the wait tint match the design system (color-mix(var(--wait) 14%, transparent) is alpha 0x24, 36/255)", () => {
  assert.equal(tokens(false).color.lineSoft, "#ebe9df"); assert.equal(tokens(true).color.lineSoft, "#313338");
  assert.equal(tokens(false).tint.wait, "#b5333324"); assert.equal(tokens(true).tint.wait, "#f7546424");
});

test("isDark: Herdr's appearance wins (Patchbay's theme setting writes Herdr's), config only when unknown", async () => {
  const { isDark } = await import("../lib/tokens.js");
  assert.equal(isDark("dark", false), false, "Herdr shows light: the sidebar is light too");
  assert.equal(isDark("light", true), true);
  assert.equal(isDark("system", true), true);
  assert.equal(isDark("system", false), false);
  assert.equal(isDark("light", undefined), false, "appearance unknown: the config says");
  assert.equal(isDark(undefined, undefined), true, "the default theme is dark");
});

test("text on the accent: white in both themes (the design's --acc-fg)", () => {
  assert.equal(tokens(false).color.accFg, "#ffffff");
  assert.equal(tokens(true).color.accFg, "#ffffff");
});

test("density: compact rows are 26 (two-line 40), normal 30 (46); other sizes stay", () => {
  assert.equal(tokens(true, "compact").size.row, 26);
  assert.equal(tokens(false, "compact").size.row, 26);
  assert.equal(tokens(true, "compact").size.row2, 40);
  assert.equal(tokens(true, "normal").size.row, 30);
  assert.equal(tokens(true).size.row, 30);
  assert.equal(tokens(true).size.row2, 46);
  assert.equal(tokens(true, "compact").size.head, 36);
  assert.equal(tokens(true, "compact").size.dense, 24);
  assert.equal(tokens(false, "compact").size.r, 8);
});

test("light palette is exactly the warm one", () => {
  assert.deepEqual(tokens(false).color, {
    canvas: "#e9e7dc", panel: "#fcfbf7", block: "#fcfbf7", blockQuiet: "#6c6b66", side: "#f2f0e7", line: "#e3e1d7", lineSoft: "#ebe9df", raise: "#ebe9df",
    fg: "#141413", fg2: "#5e5d59", fg3: "#6c6b66", acc: "#c96442", btn: "#ae5630", accFg: "#ffffff", sel: "#dcd8c8",
    wait: "#b53333", run: "#a8650a", done: "#3d7a3a", unread: "#2f6cb5", star: "#b57a00",
  });
});

test("dark palette is unchanged, plus btn", () => {
  assert.deepEqual(tokens(true).color, {
    canvas: "#1a1b1e", panel: "#1e1f22", block: "#33353a", blockQuiet: "#9c9fa7", side: "#2b2d30", line: "#393b40", lineSoft: "#313338", raise: "#393b40",
    fg: "#dfe1e5", fg2: "#a3a6ae", fg3: "#8b8f97", acc: "#548af7", btn: "#316dea", accFg: "#ffffff", sel: "#2e436e",
    wait: "#f75464", run: "#f2c55c", done: "#5fad65", unread: "#5e95fa", star: "#ffcb2e",
  });
});

test("tint.pad: run at 14% in the dark theme, run at 30% in both light palettes", () => {
  const dark = tokens(true);
  assert.equal(dark.tint.pad, `${dark.color.run}24`);
  assert.ok(dark.tint.pad.endsWith("24"));
  for (const palette of ["warm", "neutral"]) {
    const light = tokens(false, "normal", palette);
    assert.equal(light.tint.pad, `${light.color.run}4d`);
    assert.equal(light.tint.run, `${light.color.run}24`);
  }
});

test("tints: wait and run at 14%, halo is a function at 20%", () => {
  for (const dark of [false, true]) {
    const t = tokens(dark);
    assert.equal(t.tint.wait, `${t.color.wait}24`);
    assert.equal(t.tint.run, `${t.color.run}24`);
    assert.equal(t.tint.add, `${t.color.done}24`);
    assert.equal(t.tint.del, `${t.color.wait}24`);
    assert.equal(t.tint.halo(t.color.done), `${t.color.done}33`);
  }
});

test("white on btn has contrast >= 4.5 in both themes", () => {
  for (const dark of [false, true]) {
    const c = tokens(dark).color;
    assert.ok(contrast("#ffffff", c.btn) >= 4.5, `dark=${dark} ${contrast("#ffffff", c.btn)}`);
  }
});

test("light: fg3 on side has contrast >= 4.5", () => {
  const c = tokens(false).color;
  assert.ok(contrast(c.fg3, c.side) >= 4.5, `${contrast(c.fg3, c.side)}`);
});

test("themes/patchbay-light.json: warm colors and every ANSI colour >= 3.0 on the background", () => {
  const th = JSON.parse(readFileSync(new URL("../../../themes/patchbay-light.json", import.meta.url), "utf8"));
  assert.equal(th.background, "#fcfbf7"); assert.equal(th.foreground, "#141413");
  assert.equal(th.selection, "#dcd8c8"); assert.equal(th.cursor, "#141413");
  assert.deepEqual(th.colors, {
    canvas: "#e9e7dc", chrome: "#f2f0e7", surface: "#fcfbf7", raised: "#ebe9df", border: "#e3e1d7",
    muted: "#5e5d59", dim: "#6c6b66", accent: "#c96442", working: "#a8650a", blocked: "#b53333", done: "#3d7a3a",
  });
  assert.equal(th.ansi.length, 16);
  th.ansi.forEach((c, i) => assert.ok(contrast(c, th.background) >= 3.0, `ansi ${i} ${c} ${contrast(c, th.background)}`));
  th.ansi.slice(0, 8).forEach((c, i) => assert.ok(contrast(c, th.background) >= 4.5, `normal ansi ${i} ${c}`));
});

test("the neutral light palette: same keys as the warm one, achromatic greys (r = g = b) and a near-black button, readable texts and buttons; LIGHT_THEMES names each palette's Herdr theme file (themes/<name>.json), in step with it", async () => {
  const { lightOf, LIGHT_THEMES } = await import("../lib/tokens.js");
  const warm = tokens(false).color, c = tokens(false, "normal", "neutral").color;
  assert.deepEqual(Object.keys(c), Object.keys(warm));
  assert.equal(c.panel, "#ffffff");
  for (const k of ["canvas", "panel", "block", "blockQuiet", "side", "line", "lineSoft", "raise", "fg", "fg2", "fg3", "sel", "btn"]) {
    const [r, g, b] = rgb(c[k]);
    assert.ok(r === g && g === b, `${k} ${c[k]} is not grey`);
  }
  assert.ok(wcagRelativeLuminance(c.btn) < 0.03, `btn ${c.btn}`);
  assert.equal(LIGHT_THEMES.warm, "patchbay-light");
  assert.deepEqual(tokens(false, "normal", "nope").color, warm);
  assert.deepEqual(tokens(true, "normal", "neutral").color, tokens(true).color, "dark has one palette");
  for (const bg of [c.panel, c.block, c.side, c.canvas]) {
    for (const k of ["fg", "fg2", "fg3", "wait", "run", "done", "acc"]) {
      assert.ok(contrast(c[k], bg) >= 4.5, `${k} on ${bg}: ${contrast(c[k], bg)}`);
    }
  }
  assert.ok(contrast(c.accFg, c.btn) >= 4.5);
  assert.equal(lightOf({ theme_light: "patchbay-light-neutral" }), "neutral");
  assert.equal(lightOf({ theme_light: "patchbay-light" }), "warm");
  assert.equal(lightOf({ theme_light: "paper" }), "warm");
  assert.equal(lightOf(undefined), "warm");
  const th = JSON.parse(readFileSync(new URL(`../../../themes/${LIGHT_THEMES.neutral}.json`, import.meta.url), "utf8"));
  assert.deepEqual([th.background, th.foreground, th.selection, th.cursor], [c.panel, c.fg, c.sel, c.fg]);
  assert.deepEqual(th.colors, { canvas: c.canvas, chrome: c.side, surface: c.panel, raised: c.raise, border: c.line,
    muted: c.fg2, dim: c.fg3, accent: c.acc, working: c.run, blocked: c.wait, done: c.done });
  th.ansi.forEach((a, i) => assert.ok(contrast(a, th.background) >= 3.0, `ansi ${i}`));
});

test("the board's card metrics add up to its one height, 112: paddings 12 on top and 8 under the button, line 1, a gap, two title lines, a gap, line 3 at the button's 28", () => {
  const { card } = tokens(true).board;
  assert.equal(card.pt + card.line + card.gap + 2 * card.title + card.gap3 + card.foot + card.pb, 112);
  assert.deepEqual([card.pt, card.px, card.pb, card.foot], [12, 12, 8, 28]);
  assert.equal(tokens(false, "compact").board, tokens(true).board, "the board's metrics do not follow the theme or density");
});

test("unread is one blue in every theme and reads on block, panel, side and sel", () => {
  const want = [[tokens(true), "#5e95fa"], [tokens(false, "normal", "warm"), "#2f6cb5"], [tokens(false, "normal", "neutral"), "#2266a4"]];
  for (const [tk, hex] of want) {
    assert.equal(tk.color.unread, hex);
    for (const ground of ["block", "panel", "side", "sel"]) assert.ok(contrast(tk.color.unread, tk.color[ground]) >= 3, `${hex} on ${ground}`);
  }
});

test("a lit star reads on the grounds a session's row stands on, in every theme", () => {
  for (const tk of [tokens(true), tokens(false, "normal", "warm"), tokens(false, "normal", "neutral")]) {
    for (const ground of ["block", "panel", "side"]) assert.ok(contrast(tk.color.star, tk.color[ground]) >= 3, `${tk.color.star} on ${ground}`);
  }
});
