import en from "./locales/en.js";
import ru from "./locales/ru.js";

const LOCALES = { en, ru };

const fill = (text, params) => text.replace(/\{(\w+)\}/g, (whole, name) => (params && Object.hasOwn(params, name) ? String(params[name]) : whole));

export function t(lang, key, params) {
  const words = Object.hasOwn(LOCALES, lang) ? LOCALES[lang] : en;
  return fill(Object.hasOwn(words, key) ? words[key] : (en[key] ?? key), params);
}
