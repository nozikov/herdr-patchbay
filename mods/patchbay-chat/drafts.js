export const WRITE_AFTER_MS = 800;
export const MAX_IN_MEMORY = 50;

export function draftName(id) {
  const s = typeof id === "string" ? id : "";
  return /^[\w.-]{1,200}$/.test(s) && !/^\.+$/.test(s) ? `${s}.json` : null;
}

const EMPTY = () => ({ text: "", files: [] });
const fileOf = (f) => (f && typeof f.path === "string" ? { path: f.path, name: String(f.name ?? f.path.split("/").pop()), ...(f.image ? { image: true } : {}), ...(f.temp ? { temp: true } : {}) } : null);
const tidy = (d) => ({ text: typeof d?.text === "string" ? d.text : "", files: Array.isArray(d?.files) ? d.files.map(fileOf).filter(Boolean) : [] });
const blank = (d) => !d.text && !d.files.length;

export class Drafts {
  constructor(io, wait = WRITE_AFTER_MS) {
    this.io = io;
    this.wait = wait;
    this.mem = new Map();
    this.unwrittenSince = new Map();
  }

  set(id, draft, now) {
    if (!id) return;
    this.mem.delete(id);
    this.mem.set(id, tidy(draft));
    this.unwrittenSince.set(id, now);
  }

  trim() {
    for (const id of this.mem.keys()) {
      if (this.mem.size <= MAX_IN_MEMORY) return;
      if (!this.unwrittenSince.has(id) && draftName(id)) this.mem.delete(id);
    }
  }

  async load(id) {
    if (!id) return EMPTY();
    if (this.mem.has(id)) return tidy(this.mem.get(id));
    const name = draftName(id);
    let d = EMPTY();
    if (name) {
      try { d = tidy(JSON.parse((await this.io.read(name)) ?? "null")); } catch { d = EMPTY(); }
      const kept = [];
      for (const f of d.files) if (await this.io.exists(f.path).catch(() => false)) kept.push(f);
      d.files = kept;
    }
    if (!this.mem.has(id)) this.mem.set(id, d);
    const got = tidy(this.mem.get(id));
    this.trim();
    return got;
  }

  async flush(now, all = false) {
    for (const [id, at] of [...this.unwrittenSince]) {
      if (!all && now - at < this.wait) continue;
      this.unwrittenSince.delete(id);
      const name = draftName(id);
      if (!name) continue;
      const d = this.mem.get(id) ?? EMPTY();
      try {
        if (blank(d)) await this.io.remove(name);
        else await this.io.write(name, JSON.stringify(d));
      } catch {}
    }
    this.trim();
  }

  async clear(id) {
    if (!id) return;
    this.mem.set(id, EMPTY());
    this.unwrittenSince.delete(id);
    const name = draftName(id);
    if (name) { try { await this.io.remove(name); } catch {} }
  }
}
