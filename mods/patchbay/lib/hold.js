export function hold(view, name, forMs) {
  const holds = (view.holds ??= new Map()), was = holds.get(name), now = Date.now();
  if (was && now < was.until) return null;
  const mine = { until: now + forMs };
  holds.set(name, mine);
  const held = () => holds.get(name) === mine;
  return {
    held,
    lost: Boolean(was),
    longer(ms) { if (held()) mine.until = Date.now() + ms; },
    free() { if (held()) holds.delete(name); },
  };
}

export function prolong(view, name, ms) {
  const holding = view.holds?.get(name);
  if (holding) holding.until = Date.now() + ms;
}

export function isHeld(view, name) {
  const holding = view.holds?.get(name);
  return Boolean(holding) && Date.now() < holding.until;
}

export class HeldSet {
  constructor(forMs) { this.forMs = forMs; this.until = new Map(); }

  has(key) { return Date.now() < (this.until.get(key) ?? 0); }

  add(key) { this.until.set(key, Date.now() + this.forMs); return this; }

  clear() { this.until.clear(); }

  delete(key) { return this.until.delete(key); }

  get size() { return [...this.until.keys()].filter((key) => this.has(key)).length; }
}
