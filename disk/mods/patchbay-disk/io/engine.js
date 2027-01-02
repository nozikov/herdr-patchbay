import { hold, isHeld } from "../lib/hold.js";
import { dfArgs, parseDf } from "../lib/free.js";
import { itemsOf, listArgs, COPIES } from "../lib/items.js";
import { COORDINATOR_DEPTH, coordinatorRows, parseMeasured } from "../lib/measured.js";
import { LSOF_ARGS, placesOf } from "../lib/places.js";
import { checkCopy, removeArgs } from "./check.js";
import { limitedHost } from "./host-calls.js";
import { measureArgs, stopArgs } from "./measure.js";
import { NoAnswer } from "./wait.js";

const SEEN_FOR_MS = 10000;
const HELD_MS = 10000;
const IDLE_MS = 300;
const SIZE_KEPT_MS = 15 * 60000;
const WORK = "work";
const QUICK = Object.freeze({ timeout: 10000 });
const LISTING = Object.freeze({ timeout: 60000 });
const LONG = Object.freeze({ timeout: 600000 });
const NO_NAMES = Object.freeze({ worlds: [], worldNames: {} });
const NOTHING_FAILED = Object.freeze({ space: false, folders: false, programs: false });

const lastLine = (text) => String(text ?? "").trim().split("\n").pop().trim();
const isUnmeasured = (item) => item.kb == null && !item.sizeFailed;
const errorOf = (error) => (error instanceof NoAnswer ? { silent: true } : { text: lastLine(error?.message ?? error) });
let notes = 0;

export class Disk {
  constructor() {
    Object.assign(this, { space: null, items: [], listed: false, sizes: new Map(), queue: [], going: null, note: null, version: 0,
      seenAt: 0, openings: 0, listedFor: 0, placedFor: 0, looks: 0, failed: NOTHING_FAILED });
  }

  open(now = Date.now()) {
    this.seenAt = now;
    this.openings += 1;
  }

  seen() { if (this.seenAt) this.seenAt = Date.now(); }

  closed() { this.seenAt = 0; }

  isOpen(now = Date.now()) { return now - this.seenAt < SEEN_FOR_MS; }

  changed() { this.version += 1; }

  again() {
    this.failed = NOTHING_FAILED;
    this.open();
    this.changed();
  }

  isWorked() { return isHeld(this, WORK); }

  fail(what, isFailed) {
    this.failed = { ...this.failed, [what]: isFailed };
    this.changed();
  }

  remove(ids) {
    for (const item of this.items.filter((one) => ids.includes(one.id) && !one.removing)) {
      Object.assign(item, { removing: true, error: null });
      this.queue.push(item.id);
    }
    this.changed();
  }

  handOver() {
    const ids = [this.going, ...this.queue].filter(Boolean);
    Object.assign(this, { going: null, queue: [] });
    this.holds?.delete(WORK);
    return { ids, note: this.note };
  }

  takeOver(ids) {
    this.queue.push(...ids.filter((id) => id !== this.going && !this.queue.includes(id)));
    for (const item of this.items) if (ids.includes(item.id)) item.removing = true;
    this.changed();
  }

  async look(bare) {
    const turn = ++this.looks, { exec, root, home } = limitedHost(bare);
    const ask = async (path) => parseDf(await exec("df", dfArgs(path), QUICK).catch(() => null));
    const space = (await ask(root)) ?? (await ask(home));
    if (space) this.space = space;
    if (space || turn === this.looks) this.fail("space", !space);
    return space;
  }

  async work(bare) {
    const holding = hold(this, WORK, HELD_MS);
    if (!holding) return;
    this.resume();
    try {
      while (holding.held() && (this.isOpen() || this.queue.length)) {
        holding.longer(HELD_MS);
        if (!(await this.step(this.patient(bare, holding)))) await bare.sleep(IDLE_MS);
      }
    } finally {
      holding.free();
    }
  }

  resume() {
    if (this.going) this.queue.unshift(this.going);
    this.going = null;
  }

  patient(bare, holding) {
    const opening = this.openings, isLost = () => !holding.held();
    const until = (isGivenUp) => ({ ...limitedHost(bare, { onNap: () => holding.longer(HELD_MS), isGivenUp }), bare, isGivenUp });
    return { ...until(() => isLost() || this.openings !== opening), whateverOpens: until(isLost) };
  }

  async step(host) {
    if (this.queue.length) return this.removeNext(host.whateverOpens);
    if (this.listedFor !== this.openings) return this.list(host);
    if (this.placedFor !== this.openings) return this.place(host);
    const unchecked = this.items.find((item) => item.kind === "copy" && !item.verdict);
    if (unchecked) return this.check(unchecked, host);
    const unmeasured = this.items.find(isUnmeasured);
    return unmeasured ? this.measure(unmeasured, host) : false;
  }

  async list(host) {
    const opening = this.openings;
    this.look(host.bare);
    const { worlds, worldNames } = await host.names().catch(() => NO_NAMES);
    const found = await host.exec("sh", listArgs(host.root), LISTING, { what: "find" }).catch(() => null);
    if (host.isGivenUp()) return true;
    const items = found ? itemsOf(String(found.stdout ?? ""), { root: host.root, worlds, worldNames }).flatMap((item) => this.remembered(item)) : this.items.map((item) => ({ ...item, verdict: null }));
    this.items = items.map((item) => (this.queue.includes(item.id) ? { ...item, removing: true } : item));
    Object.assign(this, { listed: this.listed || Boolean(found), listedFor: opening });
    this.fail("folders", !found);
    return true;
  }

  remembered(item) {
    const kept = this.sizes.get(item.id);
    if (!kept || Date.now() - kept.at > SIZE_KEPT_MS) return [{ ...item, kb: null }];
    return kept.rows.map((row) => ({ ...item, ...row }));
  }

  async place(host) {
    const opening = this.openings;
    const places = await this.whoWorksWhere(host);
    if (host.isGivenUp()) return true;
    Object.assign(this, { places, placedFor: opening });
    return true;
  }

  async whoWorksWhere(host) {
    const lsof = await host.exec("lsof", LSOF_ARGS, LISTING).catch(() => null);
    const sources = await host.sources().catch(() => ({}));
    if (!host.isGivenUp()) this.fail("programs", lsof?.code !== 0);
    return placesOf({ ...sources, lsof });
  }

  async check(item, host) {
    const verdict = await checkCopy(item.id, { exec: host.exec, root: `${host.root}/${COPIES}`, places: this.places });
    if (!host.isGivenUp()) item.verdict = verdict;
    this.changed();
    return true;
  }

  async measure(item, host) {
    const note = `${host.tmp}/patchbay-disk-${Date.now()}-${++notes}`, depth = item.kind === "world" ? COORDINATOR_DEPTH : 0;
    let stop = null;
    const stopIt = () => { stop ??= limitedHost(host.bare).exec("sh", stopArgs(note), QUICK, { what: "stop du" }).catch(() => null); };
    this.note = note;
    const answer = await host.exec("sh", measureArgs(note, item.id, depth), LONG, { what: "du", onNap: () => { if (!this.isOpen()) stopIt(); } }).catch(() => null);
    if (!answer) stopIt();
    await stop;
    this.note = null;
    if (host.isGivenUp() || (stop && answer)) return true;
    this.measured(item, depth, parseMeasured(answer?.stdout));
    return true;
  }

  measured(item, depth, found) {
    const kb = found.kb.get(item.id);
    if (kb == null) item.sizeFailed = true;
    else {
      const rows = depth ? coordinatorRows(item, found) : [{ kb }];
      this.sizes.set(item.id, { at: Date.now(), rows });
      this.items = this.items.flatMap((one) => (one === item ? rows.map((row) => Object.assign(depth ? {} : item, row)) : [one]));
    }
    this.changed();
  }

  async removeNext(host) {
    const id = this.queue.shift(), item = this.items.find((one) => one.id === id) ?? { id, kind: "copy" };
    this.going = id;
    this.places = await this.whoWorksWhere(host);
    await this.check(item, host);
    if (host.isGivenUp()) return true;
    const error = item.verdict.why === "ready" ? await this.removedBy(host, item) : { changed: true };
    if (host.isGivenUp()) return true;
    this.going = null;
    if (error) Object.assign(item, { removing: false, error });
    else this.forget(item);
    this.changed();
    await this.look(host.bare);
    return true;
  }

  async removedBy(host, item) {
    try {
      const answer = await host.exec("git", removeArgs(item.verdict, item.id), LONG);
      return answer.code === 0 ? null : { text: lastLine(answer.stderr) };
    } catch (error) { return errorOf(error); }
  }

  forget(item) {
    this.sizes.delete(item.id);
    this.items = this.items.filter((one) => one.id !== item.id);
  }
}
