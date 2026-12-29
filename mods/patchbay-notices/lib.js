export const FALLBACK = Object.freeze({
  dark: true,
  lang: "en",
  color: Object.freeze({
    canvas: "#1a1b1e", panel: "#1e1f22", block: "#33353a", blockQuiet: "#9c9fa7", side: "#2b2d30", line: "#393b40", lineSoft: "#313338", raise: "#393b40",
    fg: "#dfe1e5", fg2: "#a3a6ae", fg3: "#8b8f97",
    acc: "#548af7", btn: "#316dea", accFg: "#ffffff", sel: "#2e436e",
    wait: "#f75464", run: "#f2c55c", done: "#5fad65", unread: "#5e95fa", star: "#ffcb2e",
  }),
  size: Object.freeze({ row: 30, row2: 46, dense: 24, head: 36, status: 24, sidebar: 288, icon: 16, glyph: 14, pad: 20, r: 8, rBox: 10, led: 8, live: 20, tile: 28, tileR: 7 }),
  font: Object.freeze({ ui: "Inter", mono: "JetBrains Mono" }),
});

const obj = (v) => (v && typeof v === "object" ? v : {});

function uiHead(published) {
  const p = obj(published);
  const pc = obj(p.color);
  return {
    dark: typeof p.dark === "boolean" ? p.dark : FALLBACK.dark,
    lang: typeof p.lang === "string" ? p.lang : FALLBACK.lang,
    color: { ...FALLBACK.color, ...pc, btn: pc.btn ?? pc.acc ?? FALLBACK.color.btn },
    size: { ...FALLBACK.size, ...obj(p.size) },
  };
}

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

export function uiOf(published) {
  const p = obj(published);
  const head = uiHead(published);
  const ch = head.dark ? CHANNEL_LIGHTNESS_CHROMA.dark : CHANNEL_LIGHTNESS_CHROMA.light;
  return {
    ...head,
    font: { ...FALLBACK.font, ...obj(p.font) },
    tint: obj(p.tint),
    channel: (hue) => oklchToHex(ch.l, ch.c, hue),
    worlds: Array.isArray(p.worlds) ? p.worlds : [],
  };
}
