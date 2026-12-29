import { t, pluralForm } from "./i18n.js";

const KB = 1024;
const GB_KB = KB * KB;
const DAY_MS = 86400000;
const WHOLE_FROM = 10;

const floorTo = (value, digits) => Math.floor(value * 10 ** digits) / 10 ** digits;

export function sizeText(kb, lang) {
  if (kb < GB_KB) return t(lang, "size.mb", { n: Math.ceil(kb / KB) });
  const gb = kb / GB_KB;
  const n = gb >= WHOLE_FROM ? String(Math.floor(gb)) : floorTo(gb, 1).toFixed(1);
  return t(lang, "size.gb", { n: n.replace(".", t(lang, "size.point")) });
}

const dayOf = (at) => { const d = new Date(at); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };

export function changedText(at, now, lang) {
  if (!at) return t(lang, "files");
  const days = Math.round((dayOf(now) - dayOf(at)) / DAY_MS);
  if (days <= 0) return t(lang, "files.today");
  if (days === 1) return t(lang, "files.yesterday");
  const d = new Date(at), two = (n) => String(n).padStart(2, "0");
  return t(lang, "files.date", { date: `${two(d.getDate())}.${two(d.getMonth() + 1)}.${d.getFullYear()}` });
}

const COUNTED = new Set(["unsaved", "commits"]);

export function whyText(verdict, lang) {
  if (!verdict) return t(lang, "why.checking");
  const key = COUNTED.has(verdict.why) ? `why.${verdict.why}.${pluralForm(verdict.n, lang)}` : `why.${verdict.why}`;
  return t(lang, key, verdict);
}

export const countText = (key, n, lang, params) => t(lang, `${key}.${pluralForm(n, lang)}`, { n, ...params });
