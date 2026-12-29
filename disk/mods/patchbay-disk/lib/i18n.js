import en from "./locales/en.js";
import ru from "./locales/ru.js";

const LOCALES = { en, ru };

const fill = (text, params) => text.replace(/\{(\w+)\}/g, (whole, name) => (params && Object.hasOwn(params, name) ? String(params[name]) : whole));

export function t(lang, key, params) {
  const words = Object.hasOwn(LOCALES, lang) ? LOCALES[lang] : en;
  return fill(Object.hasOwn(words, key) ? words[key] : (en[key] ?? key), params);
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
