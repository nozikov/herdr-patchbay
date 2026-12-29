import { sessionOfPath } from "../queue.js";

const notParent = (path, branch) => (path && sessionOfPath(path) !== branch.parent ? path : "");

export const FORK_SEARCH_PACE_MS = 4000;

function searchDue(chat, b) {
  const key = `${b.id}|${b.conv ?? ""}`, now = Date.now(), was = chat.forkSearch;
  if (was?.key === key && now - was.at < FORK_SEARCH_PACE_MS) return false;
  chat.forkSearch = { key, at: now };
  return true;
}

export const searchesForks = (chat, ad) => Boolean(chat.side && ad?.forkOf && chat.branch?.parent);

export async function sidePath(chat, ad, path, cwd, run) {
  const b = chat.branch;
  if (!searchesForks(chat, ad)) return path;
  const own = notParent(path, b);
  if (own) return own;
  const shown = notParent(chat.tail?.path, b);
  if (shown && (!b.conv || sessionOfPath(shown) === b.conv)) return shown;
  if (!searchDue(chat, b)) return "";
  const found = b.conv ? await ad.resolve(`id:${b.conv}`, run) : await ad.forkOf(b.parent, b.startedAt, cwd, run);
  return notParent(found, b);
}
