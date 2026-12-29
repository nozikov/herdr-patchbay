import { say } from "./phrases.js";

const KINDS_IN_ORDER = ["read", "edit", "run", "search", "web", "agent", "plan", "tool", "pic"];

const isThought = (step) => step.kind === "think";
export const onlyThought = (steps) => steps.length > 0 && steps.every(isThought);
const picturesOf = (step) => step.pics || (step.seen ? 1 : 0);
const total = (steps, amount) => steps.reduce((sum, step) => sum + amount(step), 0);

function countWords(steps, kind, text) {
  const n = kind === "pic" ? total(steps, picturesOf) : total(steps.filter((step) => step.kind === kind), (step) => step.count ?? 1);
  return n ? String(text[`sum.${kind}.${n === 1 ? "one" : "many"}`] ?? kind).replace("#", n) : "";
}

export function summary(steps, text) {
  if (onlyThought(steps)) return say(text, "tool.thought", { secs: total(steps, (step) => Number(step.lines?.[0]?.params?.secs) || 0) });
  const words = KINDS_IN_ORDER.map((kind) => countWords(steps, kind, text)).filter(Boolean).join(", ") || String(text["sum.worked"] ?? "");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function kindOf(steps) {
  if (onlyThought(steps)) return "think";
  const newestFirst = [...new Set(steps.filter((step) => !isThought(step)).map((step) => step.kind).reverse())];
  const amount = (kind) => total(steps.filter((step) => step.kind === kind), (step) => step.count ?? 1);
  return newestFirst.reduce((best, kind) => (best === null || amount(kind) > amount(best) ? kind : best), null) ?? "tool";
}
