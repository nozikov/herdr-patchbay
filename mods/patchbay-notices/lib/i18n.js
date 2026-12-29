import en from "./locales/en.js";
import ru from "./locales/ru.js";

const LOCALES = { en, ru };

export function t(lang, key, params) {
  const own = (d) => (d && Object.hasOwn(d, key) ? d[key] : undefined);
  let s = own(LOCALES[lang]) ?? own(en) ?? key;
  if (params) {
    s = s.replace(/\{(\w+)\}/g, (m, name) => (Object.hasOwn(params, name) ? String(params[name]) : m));
  }
  return s;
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
