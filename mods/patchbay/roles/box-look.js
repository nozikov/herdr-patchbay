import { isSuggestion } from "../lib/box-style.js";
import { suggestionPossible } from "../lib/box-probe.js";
import { boxWords, isLocal, readsBox } from "../lib/sleep-rules.js";
import { screenOf, styledScreenOf } from "../io.js";

export const FREE = "free", DRAFT = "draft", UNSEEN = "unseen", UNSURE = "unsure";

async function styleOf(agent, address) {
  const painted = isLocal(address) ? await styledScreenOf(address) : null;
  return isSuggestion(painted, (text) => boxWords(agent, text));
}

export async function lookInBox(agent, address, screen) {
  if (!readsBox(agent)) return { look: FREE, words: "" };
  const words = boxWords(agent, screen ?? await screenOf(address));
  if (!words) return { look: words === "" ? FREE : UNSEEN, words };
  const isQuiet = await styleOf(agent, address);
  if (isQuiet === null) return { look: suggestionPossible(agent, words) ? UNSURE : DRAFT, words };
  return { look: isQuiet ? FREE : DRAFT, words };
}
