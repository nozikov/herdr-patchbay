import { hold } from "../lib/hold.js";
import { dfArgs, parseDf } from "../lib/free.js";
import { itemsOf, listArgs, COPIES } from "../lib/items.js";
import { COORDINATOR_DEPTH, coordinatorRows, parseMeasured } from "../lib/measured.js";
import { LSOF_ARGS, placesOf } from "../lib/places.js";
import { checkCopy, removeArgs } from "./check.js";
import { measureArgs, stopArgs } from "./measure.js";
import { whileWaiting } from "./wait.js";

const SEEN_FOR_MS = 10000;
const HELD_MS = 10000;
const IDLE_MS = 300;
const SIZE_KEPT_MS = 15 * 60000;
const LISTING = Object.freeze({ timeout: 60000 });
const LONG = Object.freeze({ timeout: 600000 });

const lastLine = (text) => String(text ?? "").trim().split("\n").pop().trim();
let notes = 0;

export class Disk {
  constructor() {
    Object.assign(this, { space: null, items: [], listed: false, sizes: new Map(), queue: [], version: 0, seenAt: 0, openings: 0, listedFor: 0, wanted: false });
  }

  open(now = Date.now()) {
    this.seenAt = now;
    this.openings += 1;
  }

  seen() { if (this.seenAt) this.seenAt = Date.now(); }

  closed() { this.seenAt = 0; }

  isOpen(now = Date.now()) { return now - this.seenAt < SEEN_FOR_MS; }

  changed() { this.version += 1; }

  remove(ids) {
    for (const item of this.items.filter((one) => ids.includes(one.id) && !one.removing)) {
      Object.assign(item, { removing: true, error: null });
      this.queue.push(item.id);
    }
    this.changed();
  }

  async look({ exec, root, home }) {
    const ask = async (path) => parseDf(await exec("df", dfArgs(path), LISTING).catch(() => null));
    const space = (await ask(root)) ?? (await ask(home));
    if (space) this.space = space;
    this.changed();
    return space;
  }

  async work(host) {
    const holding = hold(this, "work", HELD_MS);
    if (!holding) return;
    try {
      while (holding.held() && (this.isOpen() || this.queue.length)) {
        holding.longer(HELD_MS);
        if (!(await this.step(this.patient(host, holding)))) await host.sleep(IDLE_MS);
      }
    } finally {
      holding.free();
    }
  }

  patient(host, holding) {
    const exec = (command, args, options, onNap = () => {}) => whileWaiting(host.exec(command, args, options), host.sleep, () => { holding.longer(HELD_MS); onNap(); });
    return { ...host, exec };
  }

  async step(host) {
    if (this.queue.length) return this.removeNext(host);
    if (this.listedFor !== this.openings) return this.list(host);
    const unchecked = this.items.find((item) => item.kind === "copy" && !item.verdict);
    if (unchecked) return this.check(unchecked, host);
    const unmeasured = this.items.find((item) => item.kb == null);
    return unmeasured ? this.measure(unmeasured, host) : false;
  }

  async list(host) {
    const opening = this.openings;
    await this.look(host);
    const { worlds, worldNames } = await host.names();
    const listed = await host.exec("sh", listArgs(host.root), LISTING).catch(() => null);
    this.places = await this.whoWorksWhere(host);
    this.items = itemsOf(String(listed?.stdout ?? ""), { root: host.root, worlds, worldNames }).flatMap((item) => this.remembered(item))
      .map((item) => (this.queue.includes(item.id) ? { ...item, removing: true } : item));
    Object.assign(this, { listed: true, listedFor: opening });
    this.changed();
    return true;
  }

  remembered(item) {
    const kept = this.sizes.get(item.id);
    if (!kept || Date.now() - kept.at > SIZE_KEPT_MS) return [{ ...item, kb: null }];
    return kept.rows.map((row) => ({ ...item, ...row }));
  }

  async whoWorksWhere(host) {
    const lsof = await host.exec("lsof", LSOF_ARGS, LISTING).catch(() => null);
    return placesOf({ ...(await host.sources()), lsof });
  }

  async check(item, host) {
    item.verdict = await checkCopy(item.id, { exec: host.exec, root: `${host.root}/${COPIES}`, places: this.places });
    this.changed();
    return true;
  }

  async measure(item, host) {
    const note = `${host.tmp}/patchbay-disk-${Date.now()}-${++notes}`, depth = item.kind === "world" ? COORDINATOR_DEPTH : 0;
    let stop = null;
    const stopWhenClosed = () => { if (!stop && !this.isOpen()) stop = host.exec("sh", stopArgs(note), LISTING).catch(() => null); };
    const answer = await host.exec("sh", measureArgs(note, item.id, depth), LONG, stopWhenClosed).catch(() => null);
    await stop;
    if (stop) return true;
    const measured = parseMeasured(answer?.stdout);
    const rows = depth ? coordinatorRows(item, measured) : [{ kb: measured.kb.get(item.id) ?? 0 }];
    this.sizes.set(item.id, { at: Date.now(), rows });
    this.items = this.items.flatMap((one) => (one === item ? rows.map((row) => Object.assign(depth ? {} : item, row)) : [one]));
    this.changed();
    return true;
  }

  async removeNext(host) {
    const id = this.queue.shift(), item = this.items.find((one) => one.id === id);
    if (!item) return true;
    this.places = await this.whoWorksWhere(host);
    await this.check(item, host);
    const isReady = item.verdict.why === "ready";
    const answer = isReady ? await host.exec("git", removeArgs(item.verdict, id), LONG).catch((error) => ({ code: null, stderr: String(error?.message ?? error) })) : null;
    if (answer?.code === 0) this.forget(item);
    else Object.assign(item, { removing: false, error: isReady ? { text: lastLine(answer.stderr) } : { changed: true } });
    await this.look(host);
    return true;
  }

  forget(item) {
    this.sizes.delete(item.id);
    this.items = this.items.filter((one) => one !== item);
  }
}
