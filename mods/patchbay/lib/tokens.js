const SIZE = Object.freeze({ row: 30, row2: 46, dense: 24, head: 36, status: 24, sidebar: 288, icon: 16, glyph: 14, pad: 20, r: 8, rBox: 10, led: 8, live: 20, tile: 28, tileR: 7 });
const COMPACT = Object.freeze({ ...SIZE, row: 26, row2: 40 });

const FONT = Object.freeze({ ui: "Inter", mono: "JetBrains Mono" });
const BOARD = Object.freeze({
  pad: 20, gap: 12, head: 52, colHead: 32, hover: 0.7, inset: 4, find: 240, tabField: 160, iconButton: 20, busy: 0.5,
  card: Object.freeze({ px: 12, pt: 12, pb: 8, line: 16, gap: 8, title: 18, gap3: 4, foot: 28, between: 8 }),
});

const LIGHT = Object.freeze({
  canvas: "#e9e7dc", panel: "#fcfbf7", block: "#fcfbf7", blockQuiet: "#6c6b66", side: "#f2f0e7", line: "#e3e1d7", lineSoft: "#ebe9df", raise: "#ebe9df",
  fg: "#141413", fg2: "#5e5d59", fg3: "#6c6b66",
  acc: "#c96442", btn: "#ae5630", accFg: "#ffffff", sel: "#dcd8c8",
  wait: "#b53333", run: "#a8650a", done: "#3d7a3a", unread: "#2f6cb5", star: "#b57a00",
});

const NEUTRAL = Object.freeze({
  canvas: "#ededed", panel: "#ffffff", block: "#ffffff", blockQuiet: "#636363", side: "#f6f6f6", line: "#dfdfdf", lineSoft: "#e9e9e9", raise: "#ededed",
  fg: "#333333", fg2: "#525252", fg3: "#636363",
  acc: "#2266a4", btn: "#262626", accFg: "#ffffff", sel: "#dbdbdb",
  wait: "#a30014", run: "#a04600", done: "#00703e", unread: "#2266a4", star: "#b57a00",
});
const RINGS = Object.freeze({ light: { wait: "#e8001c", done: "#00a344" }, dark: { wait: "#ff3b4a", done: "#2fd46a" } });
const LIGHTS = Object.freeze({ warm: LIGHT, neutral: NEUTRAL });
export const LIGHT_THEMES = Object.freeze({ warm: "patchbay-light", neutral: "patchbay-light-neutral" });
export function lightOf(s) {
  return Object.keys(LIGHT_THEMES).find((k) => LIGHT_THEMES[k] === s?.theme_light) ?? "warm";
}

const DARK = Object.freeze({
  canvas: "#1a1b1e", panel: "#1e1f22", block: "#33353a", blockQuiet: "#9c9fa7", side: "#2b2d30", line: "#393b40", lineSoft: "#313338", raise: "#393b40",
  fg: "#dfe1e5", fg2: "#a3a6ae", fg3: "#8b8f97",
  acc: "#548af7", btn: "#316dea", accFg: "#ffffff", sel: "#2e436e",
  wait: "#f75464", run: "#f2c55c", done: "#5fad65", unread: "#5e95fa", star: "#ffcb2e",
});

const ALPHA_14 = "24";
const ALPHA_20 = "33";
const ALPHA_30 = "4d";
const ALPHA_45 = "73";
const ALPHA_60 = "99";

const CHANNEL_LIGHTNESS_CHROMA = { light: { l: 0.52, c: 0.12 }, dark: { l: 0.74, c: 0.14 } };

function oklchToLinearSrgb(l, c, h) {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.2914855480 * b) ** 3;
  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.7076147010 * s_,
  ];
}

const inGamut = (rgb) => rgb.every((v) => v >= -1e-6 && v <= 1 + 1e-6);

function srgbByteHex(v) {
  const x = Math.min(1, Math.max(0, v));
  const s = x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;
  return Math.round(s * 255).toString(16).padStart(2, "0");
}

export function oklchToHex(l, c, h) {
  const L = Math.min(1, Math.max(0, l));
  let rgb = oklchToLinearSrgb(L, c, h);
  if (!inGamut(rgb)) {
    let lo = 0, hi = c;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (inGamut(oklchToLinearSrgb(L, mid, h))) lo = mid; else hi = mid;
    }
    rgb = oklchToLinearSrgb(L, lo, h);
  }
  return `#${rgb.map(srgbByteHex).join("")}`;
}

export function tokens(dark, density = "normal", light = "warm") {
  const ch = dark ? CHANNEL_LIGHTNESS_CHROMA.dark : CHANNEL_LIGHTNESS_CHROMA.light;
  const ring = dark ? RINGS.dark : RINGS.light;
  const color = { ...(dark ? DARK : LIGHTS[light] ?? LIGHT) };
  return {
    density: density === "compact" ? "compact" : "normal",
    size: density === "compact" ? COMPACT : SIZE,
    font: FONT,
    board: BOARD,
    color,
    tint: { wait: color.wait + ALPHA_14, run: color.run + ALPHA_14, pad: color.run + (dark ? ALPHA_14 : ALPHA_30), add: color.done + ALPHA_14, del: color.wait + ALPHA_14, found: color.run + ALPHA_30, foundNow: color.run + ALPHA_60, ringWait: ring.wait, ringDone: ring.done, halo: (c) => c + ALPHA_20,
      diffAdd: color.done + ALPHA_30, diffMod: color.unread + ALPHA_30, diffGone: color.fg3 + ALPHA_30,
      diffAddWord: color.done + ALPHA_45, diffModWord: color.unread + ALPHA_45 },
    channel: (hue) => oklchToHex(ch.l, ch.c, hue),
  };
}

export function isDark(theme, appDark) {
  if (typeof appDark === "boolean") return appDark;
  return theme !== "light";
}
