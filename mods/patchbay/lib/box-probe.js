const AGENTS_WITH_SUGGESTIONS = new Set(["claude"]);
const OPENS_A_LIST_OR_IS_ONE = /^([/!@#]|\d+\.\s)/;

export const suggestionPossible = (agent, words) => AGENTS_WITH_SUGGESTIONS.has(agent) && Boolean(words) && !OPENS_A_LIST_OR_IS_ONE.test(words);

const letters = (words) => words.replace(/\s+/g, "");

export function afterSpace(before, after) {
  if (after === null) return "unreadable";
  if (after === "") return "suggestion";
  return letters(after) === letters(before) ? "draft" : "changed";
}
