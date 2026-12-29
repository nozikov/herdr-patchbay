import { isCoordinator } from "./session-blocks.js";
import { t } from "./i18n.js";
import { lossesOf } from "./worktrees.js";

const coordinatesWorld = (asker, card) => isCoordinator(asker) && !isCoordinator(card) && card.worldId === asker.worldId;
const startedByAsker = (asker, card) => Boolean(asker.id) && card.startedFrom === asker.id;

export function closeTarget(cards, asker, ref) {
  const live = (cards ?? []).filter((card) => !card.closed && card.address && card.worldId === asker.worldId);
  const exact = live.find((card) => card.id === ref || card.address === ref);
  const named = live.filter((card) => card.name === ref);
  if (!exact && named.length > 1) return { error: `Two sessions are named "${ref}"; use the terminal address from patchbay-state.` };
  const card = exact ?? named[0];
  if (!card) return { error: `No live session "${ref}" in your world.` };
  if (!startedByAsker(asker, card) && !coordinatesWorld(asker, card)) return { error: `"${card.name}" was not started by you; only its starter or the world's coordinator can close it.` };
  return { card };
}

const lossLine = (lang, fact) => (fact.kind === "unknown"
  ? `${t(lang, `wt.fact.unknown.${fact.check}`)} ${t(lang, `wt.close.unknown.${fact.check}`)}`
  : t(lang, `wt.close.${fact.kind}`, fact));

export function closeRefusal(lang, name, info, closed) {
  const head = t(lang, closed ? "wt.close.kept" : "wt.close.open", { name, path: info.path });
  return [head, ...lossesOf(info.facts).map((fact) => `- ${lossLine(lang, fact)}`)].join("\n");
}
