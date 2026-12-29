export const VISITS_KEPT = 50;
export const WAIT_FOR_FOCUS_MS = 2000;

export const noVisits = () => ({ list: [], at: -1, going: null });

export function visited(h, id, now) {
  if (!id) return h;
  if (h.going) {
    if (id === h.going.id || now > h.going.until) return visitedNow({ ...h, going: null }, id);
    return h;
  }
  return visitedNow(h, id);
}

function visitedNow(h, id) {
  if (h.list[h.at] === id) return h;
  const list = [...h.list.slice(0, h.at + 1), id].slice(-VISITS_KEPT);
  return { list, at: list.length - 1, going: null };
}

export function stepVisits(h, dir, alive, now) {
  for (let i = h.at + dir; i >= 0 && i < h.list.length; i += dir) {
    const id = h.list[i];
    if (id !== h.list[h.at] && alive(id)) return { h: { ...h, at: i, going: { id, until: now + WAIT_FOR_FOCUS_MS } }, id };
  }
  return null;
}
