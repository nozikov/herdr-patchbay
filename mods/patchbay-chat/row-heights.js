const SAME_WIDTH_PX = 1;
const SETTLES_MS = 4000;
const NEW_AT_ONCE = 30, ALL_AT_ONCE = 60, AROUND_SHOWN = 2;

function nearestFirst(count, near, most, wanted) {
  const found = [];
  const take = (i) => { if (i >= 0 && i < count && found.length < most && wanted(i)) found.push(i); };
  const from = Math.min(near, count - 1);
  take(from);
  for (let away = 1; away < count && found.length < most; away++) {
    take(from - away);
    take(from + away);
  }
  return found;
}

export class RowHeights {
  constructor(width = 0) {
    this.rows = new Map();
    this.width = width;
  }

  get size() { return this.rows.size; }
  has(key) { return this.rows.has(key); }
  get(key) { return this.rows.get(key)?.height; }

  set(key, height, now = Date.now()) {
    const known = this.rows.get(key);
    this.rows.set(key, { height, since: known?.since ?? now });
    return known?.height !== height;
  }

  clear() {
    this.rows.clear();
  }

  widthChanged(width) {
    if (Math.abs(this.width - width) <= SAME_WIDTH_PX) return false;
    this.width = width;
    return true;
  }

  settling(key, now) {
    return now - this.rows.get(key).since < SETTLES_MS;
  }

  toMeasure(keys, { near, shown }, now = Date.now()) {
    const known = keys.map((key) => this.has(key));
    const inView = (i) => Boolean(shown) && i >= shown.start - AROUND_SHOWN && i < shown.end + AROUND_SHOWN;
    const fresh = nearestFirst(keys.length, near, NEW_AT_ONCE, (i) => !known[i]);
    const again = keys.flatMap((key, i) => (known[i] && (inView(i) || this.settling(key, now)) ? [i] : []));
    return [...fresh, ...again].slice(0, ALL_AT_ONCE);
  }
}
