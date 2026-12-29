import { formatWhen } from "./i18n.js";
import { shortened } from "./find-files.js";
import { lastSegment } from "./history.js";
import { projectOf } from "./new-session.js";
import { markOf } from "./world-mark.js";

const joined = (...parts) => parts.filter(Boolean).join(" · ");

export function historyRow(r, found, { lang, now, home }) {
  return { id: `history:${r.id}`, kind: "history", conv: r.id, title: r.title ?? "", sub: r.task ?? "",
    meta: joined(formatWhen(lang, r.at, now), r.projectName ?? lastSegment(r.cwd)), ...markOf(r),
    where: shortened(r.cwd ?? "", home), found };
}

function cardPlace(card, config) {
  const world = (config?.worlds ?? []).find((w) => w.id === card.worldId);
  return projectOf(config, card.projectId)?.name || world?.name || "";
}

export function taskRows(board, config) {
  const cards = (board?.columns ?? []).flatMap((c) => c.cards);
  const seen = new Set();
  return cards.filter((c) => !seen.has(c.id) && seen.add(c.id)).map((c) => ({ id: `tasks:${c.id}`, kind: "tasks", cardId: c.id,
    key: c.key, title: c.title ?? "", meta: cardPlace(c, config), ...markOf(c), where: c.url || c.key }));
}

export function ideaRow(i, { lang, now }) {
  return { id: `ideas:${i.id}`, kind: "ideas", idea: i.id, title: i.title, sub: i.body ?? "", meta: i.project ?? "", ...markOf(i),
    where: joined(i.project, formatWhen(lang, i.at, now)) };
}
