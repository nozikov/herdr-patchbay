const isAnswer = (x) => x.kind === "agent" && !x.note;
const isWork = (x) => x.kind === "tools" || x.kind === "agent";

function segments(items) {
  const out = [];
  let from = 0;
  items.forEach((x, i) => {
    if (x.kind !== "user") return;
    if (i > from) out.push([from, i]);
    from = i + 1;
  });
  if (items.length > from) out.push([from, items.length]);
  return out;
}

function foldOfSegment(items, from, to) {
  const part = items.slice(from, to);
  const answer = part.findLastIndex(isAnswer);
  const work = part.slice(0, Math.max(0, answer)).filter(isWork);
  if (!work.some((x) => x.kind === "tools")) return null;
  return { id: `w:${part[answer].id}`, first: work[0].id, last: part[part.length - 1].id, hidden: new Set(work.map((x) => x.id)) };
}

export function workFolds(items, busy) {
  return segments(items).filter(([, to]) => !(busy && to === items.length)).map(([from, to]) => foldOfSegment(items, from, to)).filter(Boolean);
}

export const answersOf = (items, busy) => new Set(segments(items).filter(([, to]) => !(busy && to === items.length))
  .map(([from, to]) => items.slice(from, to).findLast(isAnswer)?.id).filter(Boolean));
