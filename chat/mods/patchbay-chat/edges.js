function matching(room, same) {
  for (let n = 0; n < room; n++) if (!same(n)) return n;
  return room;
}

export function changedPart(was, now) {
  const room = Math.min(was.length, now.length);
  const start = matching(room, (n) => was[n] === now[n]);
  const end = matching(room - start, (n) => was[was.length - 1 - n] === now[now.length - 1 - n]);
  return { start, wasTo: was.length - end, nowTo: now.length - end };
}
