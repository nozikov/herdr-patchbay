export const ALL = "all";
const LARGE_KB = 500 * 1024;

const sum = (items) => items.reduce((total, item) => total + (item.kb ?? 0), 0);
const largestFirst = (a, b) => (b.kb ?? 0) - (a.kb ?? 0);
const isReady = (item) => item.verdict?.why === "ready" && !item.removing;

function byGroup(rows) {
  const groups = new Map();
  for (const row of rows) groups.set(row.group, [...(groups.get(row.group) ?? []), row]);
  return groups;
}

export function readyOf(items) {
  const ready = items.filter(isReady);
  return { ids: ready.map((item) => item.id), n: ready.length, kb: sum(ready), measured: ready.every((item) => item.kb != null) };
}

const KINDS = Object.freeze(["space", "folders", "programs"]);
const unreadOf = (failed, items) => [...KINDS.filter((kind) => failed[kind]), ...(items.some((item) => item.sizeFailed) ? ["sizes"] : [])];

export function diskModel({ items, listed, space, failed = {}, open = false, asked = null }) {
  const isLarge = (item) => (item.kb ?? 0) >= LARGE_KB || Boolean(item.error) || Boolean(item.removing) || Boolean(item.sizeFailed);
  const rows = items.filter((item) => item.kind !== "world");
  const groups = byGroup(rows);
  const askedOne = rows.some((item) => item.id === asked && isReady(item));
  const isShown = (item) => (askedOne ? item.id === asked : open || isLarge(item));
  return {
    space, listed, open, asked, askedOne,
    unread: unreadOf(failed, items),
    herdrKb: sum(rows),
    left: items.filter((item) => item.kb == null && !item.sizeFailed).length,
    small: rows.filter((item) => !isLarge(item)).length,
    ready: readyOf(rows),
    groups: [...groups].map(([id, all]) => ({ id, kind: all[0].kind, title: all[0].title, kb: sum(all), rows: all.filter(isShown).sort(largestFirst) }))
      .filter((group) => group.rows.length).sort(largestFirst),
  };
}
