export function stampTime(s, timestamp) {
  const at = Date.parse(timestamp);
  if (Number.isFinite(at)) {
    if (!s.firstAt || at < s.firstAt) s.firstAt = at;
    if (at > s.lastAt) s.lastAt = at;
  }
  return at;
}
