const CALLS_KEPT = 200, RUNNING_KEPT = 50;

export class Calls {
  constructor() {
    this.byId = new Map();
    this.clearRunning();
  }

  clearRunning() {
    this.running = new Map();
  }

  begin(id, call) {
    this.byId.set(id, call);
    this.running.set(id, call);
    forgetOldest(this.byId, CALLS_KEPT);
    forgetOldest(this.running, RUNNING_KEPT);
  }

  end(id) {
    const call = this.byId.get(id) ?? null;
    this.byId.delete(id);
    this.running.delete(id);
    return call;
  }

  newest() {
    return [...this.running.values()].at(-1) ?? null;
  }
}

export function forgetOldest(map, kept) {
  for (const key of map.keys()) {
    if (map.size <= kept) return;
    map.delete(key);
  }
}
