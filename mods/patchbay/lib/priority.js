import { t } from "./i18n.js";

export const LEVELS = Object.freeze(["highest", "high", "medium", "low", "lowest"]);
export const USUAL = "medium";
const LANGS = ["en", "ru"];

export const isLevel = (value) => LEVELS.includes(value);
export const levelOf = (value) => (isLevel(value) ? value : USUAL);
export const priorityOf = (record) => (isLevel(record?.priority) && record.priority !== USUAL ? { priority: record.priority } : {});

const plain = (name) => String(name ?? "").trim().toLowerCase();

export function levelNamed(name) {
  const wanted = plain(name);
  return LEVELS.find((level) => level === wanted || LANGS.some((lang) => plain(t(lang, `priority.${level}`)) === wanted)) ?? null;
}

export function trackerPriority(field) {
  const level = levelNamed(field?.name);
  return level ? { priority: level } : {};
}
