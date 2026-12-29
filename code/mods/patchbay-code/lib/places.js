export const PLACES = "patchbay.code.places";
export const PLACES_MAX = 50;

const EMPTY = Object.freeze({ items: [], at: -1 });
const stackOf = (stack) => (Array.isArray(stack?.items) ? stack : EMPTY);
const samePlace = (a, b) => Boolean(a && b) && a.path === b.path && a.line === b.line;

export function push(stack, place) {
  const { items, at } = stackOf(stack);
  const kept = items.slice(0, at + 1);
  if (samePlace(kept.at(-1), place)) return { items: kept, at: kept.length - 1 };
  const next = [...kept, place].slice(-PLACES_MAX);
  return { items: next, at: next.length - 1 };
}

export function back(stack) {
  const current = stackOf(stack);
  if (current.at <= 0) return { stack: current, place: null };
  return { stack: { ...current, at: current.at - 1 }, place: current.items[current.at - 1] };
}

export function forward(stack) {
  const current = stackOf(stack);
  if (current.at >= current.items.length - 1) return { stack: current, place: null };
  return { stack: { ...current, at: current.at + 1 }, place: current.items[current.at + 1] };
}
