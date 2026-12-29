import en from "./locales/en.js";
import ru from "./locales/ru.js";
import { atLeast } from "./compare.js";

const LOCALES = { en, ru };

export function t(lang, key, params) {
  const own = (d) => (d && Object.hasOwn(d, key) ? d[key] : undefined);
  let s = own(LOCALES[lang]) ?? own(en) ?? key;
  if (params) {
    s = s.replace(/\{(\w+)\}/g, (m, name) => (Object.hasOwn(params, name) ? String(params[name]) : m));
  }
  return s;
}

export function formatAge(lang, ms) {
  const min = Math.floor(ms / 60000);
  if (!atLeast(min, 1)) return t(lang, "age.now");
  if (min < 60) return t(lang, "age.m", { n: min });
  const h = Math.floor(min / 60);
  if (h < 24) return t(lang, "age.h", { n: h });
  return t(lang, "age.d", { n: Math.floor(h / 24) });
}

export function formatClock(at) {
  const d = new Date(at);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function formatWhen(lang, at, now) {
  const day = (x) => { const d = new Date(x); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
  const time = formatClock(at);
  const days = Math.round((day(now) - day(at)) / 86400000);
  if (days === 0) return t(lang, "when.today", { time });
  if (days === 1) return t(lang, "when.yesterday", { time });
  const d = new Date(at);
  return t(lang, "when.date", { date: `${d.getDate()}.${String(d.getMonth() + 1).padStart(2, "0")}`, time });
}

export function pluralForm(n, lang) {
  if (lang === "ru") {
    const d = n % 10, h = n % 100;
    if (d === 1 && h !== 11) return "one";
    if (d >= 2 && d <= 4 && (h < 12 || h > 14)) return "few";
    return "many";
  }
  return n === 1 ? "one" : "many";
}
