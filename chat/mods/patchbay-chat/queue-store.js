import { plainRow } from "./queue.js";
import { HeldSet } from "./busy-hold.js";

export const STALE_WORDS_MS = 3600000;
export const WRITE_HELD_MS = 3000;

const NAME = /^(m[\w-]{1,80})\.json$/;
const isObj = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const nameOf = (id) => `${id}.json`;

export function recordOf(row, place) {
  const { sending, removed: _r, ...rest } = row;
  const { heldSince: _h, sent, ...plain } = plainRow(rest);
  const outcome = Object.fromEntries(["failed", "raw", "doubt", "boxed"].filter((k) => row[k]).map((k) => [k, row[k]]));
  const typed = row.sent ?? sent;
  return { ...plain, ...outcome, ...(typed ? { sent: typed } : {}), ...(sending ? { going: true } : {}), place };
}

export function parseRecord(text) {
  try {
    const r = JSON.parse(text);
    const good = isObj(r) && typeof r.id === "string" && typeof r.addr === "string" && typeof r.text === "string" && Array.isArray(r.files) && isObj(r.place);
    return good ? r : null;
  } catch { return null; }
}

const waits = (record) => !record.going && !record.failed && !record.stopped;

export function whereTo(record, { addr, session, bornAt, shows, now }) {
  const sameTerminal = record.place.born != null && bornAt(record.addr) === record.place.born;
  if (sameTerminal && waits(record) && !record.filesGone && now - record.at < STALE_WORDS_MS) return shows === "side" && record.addr !== addr ? null : { addr: record.addr, asks: false };
  const here = sameTerminal ? record.addr === addr : Boolean(session) && record.place.session === session;
  return here && addr ? { addr, asks: true } : null;
}

export function rowOf(record, { addr, asks }, maybeSent) {
  const { place: _p, going, filesGone: _g, ...row } = record;
  if (going) return { ...row, addr, failed: maybeSent, doubt: true };
  if (asks && waits(record)) return { ...row, addr, stopped: true, fromBox: true };
  return { ...row, addr };
}

export class QueueStore {
  constructor(io) {
    this.io = io;
    this.texts = new Map();
    this.onDisk = new Map();
    this.unsettled = new Set();
    this.writing = new HeldSet(WRITE_HELD_MS);
    this.known = new Set();
    this.orphans = new Map();
    this.loaded = false;
  }

  wanted(id) { return this.texts.get(id) ?? null; }

  isSettled(id) { return !this.unsettled.has(id); }

  async putOnce(id) {
    const text = this.wanted(id), was = this.onDisk.get(id) ?? null;
    try { await (text === null ? this.io.remove(nameOf(id)) : this.io.write(nameOf(id), text, was)); } catch {}
    if (text === null) this.onDisk.delete(id); else this.onDisk.set(id, text);
  }

  async settle(id) {
    if (this.writing.has(id)) return;
    while (this.wanted(id) !== (this.onDisk.get(id) ?? null)) {
      this.writing.add(id);
      await this.putOnce(id);
    }
    this.writing.delete(id);
    this.unsettled.delete(id);
  }

  settleAll() {
    for (const id of this.unsettled) this.settle(id);
  }

  save(record) {
    const text = JSON.stringify(record);
    this.known.add(record.id);
    if (text === this.wanted(record.id)) return;
    this.texts.set(record.id, text);
    this.unsettled.add(record.id);
    this.settle(record.id);
  }

  drop(id) {
    this.known.add(id);
    this.orphans.delete(id);
    if (!this.texts.delete(id)) return;
    this.unsettled.add(id);
    this.settle(id);
  }

  letGo(id) {
    const record = parseRecord(this.texts.get(id));
    if (record) this.orphans.set(id, record);
  }

  take(id) {
    const record = this.orphans.get(id) ?? null;
    this.orphans.delete(id);
    return record;
  }

  waiting() {
    return [...this.orphans.values()].sort((a, b) => a.at - b.at);
  }

  async load() {
    const names = (await this.io.list()).filter((n) => NAME.test(n));
    for (const name of names) await this.loadOne(name);
    this.loaded = true;
  }

  async loadOne(name) {
    const id = NAME.exec(name)[1], text = await this.io.read(name).catch(() => null), record = parseRecord(text);
    if (!record || record.id !== id || this.known.has(id)) return;
    const there = await Promise.all(record.files.map((f) => this.io.exists(f.path)));
    if (this.known.has(id)) return;
    this.known.add(id);
    this.texts.set(id, text);
    this.onDisk.set(id, text);
    this.orphans.set(id, there.every(Boolean) ? record : { ...record, files: record.files.filter((_f, i) => there[i]), filesGone: true });
  }
}
