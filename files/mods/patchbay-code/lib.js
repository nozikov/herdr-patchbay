import en from "./lib/locales/en.js";
import { t } from "./lib/i18n.js";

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

export function uiOf(published) {
  const p = obj(published), head = uiHead(published);
  return {
    ...head,
    font: { ...FALLBACK.font, ...obj(p.font) },
    text: Object.fromEntries(Object.keys(en).map(key => [key, t(head.lang, key)])),
    tint: { add: obj(p.tint).add ?? null, del: obj(p.tint).del ?? null },
  };
}
