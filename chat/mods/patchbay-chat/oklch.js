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

export function channelOf(dark) {
  const ch = dark ? CHANNEL_LIGHTNESS_CHROMA.dark : CHANNEL_LIGHTNESS_CHROMA.light;
  return (hue) => oklchToHex(ch.l, ch.c, hue);
}
