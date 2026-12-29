import { readReply, linesOf } from "./log-reply.js";

export const PAGE = 200;
export const KEEP = 2000;
export const CAP = 8 * 1024 * 1024;
export const QUICK_CAP = 256 * 1024;
export const CATCH_UP_CAP = 2 * 1024 * 1024;
const HELD_AFTER_TRIM = KEEP * 3 / 4;
const NO_LIMIT = 1e9;

const NOTHING_READ = { start: null, end: 0, pageMessages: 0, short: false };
const NO_NEWS = Object.freeze({ news: "none", records: [] });
const messagesIn = (records) => records.reduce((n, r) => n + (r.kind === "result" ? 0 : 1), 0);

export const mayAutoLoad = (tail, spent) => !spent && Boolean(tail?.path && tail.start > 0 && tail.pageMessages > 0);

export class LogTail {
  constructor(run) {
    this.run = run;
    this.path = null;
    this.reset();
  }

  reset() {
    Object.assign(this, NOTHING_READ, { records: [] });
  }

  held() {
    return Object.fromEntries(["path", "records", ...Object.keys(NOTHING_READ)].map((k) => [k, this[k]]));
  }

  resume(held) {
    Object.assign(this, held);
  }

  open(path) {
    const other = path !== this.path;
    if (other) {
      this.path = path;
      this.reset();
    }
    return other;
  }

  openAt(path, off) {
    this.open(path);
    this.start = this.end = off;
  }

  async ask(edge, what, ...numbers) {
    const { path } = this, was = this[edge];
    const { stdout } = await this.run([what, path, ...numbers.map(String)]);
    const outdated = path !== this.path || was !== this[edge];
    return readReply(outdated ? null : stdout);
  }

  async pull(cap = CAP) {
    if (!this.path) return NO_NEWS;
    const opening = this.start === null;
    const reply = await (opening ? this.ask("start", "newest", PAGE, cap) : this.ask("end", "since", this.end, CATCH_UP_CAP));
    if (reply.state === "gone") this.path = null;
    if (reply.state === "gone" || reply.state === "again") {
      this.reset();
      return { news: reply.state, records: [] };
    }
    if (reply.state !== "read") return NO_NEWS;
    return opening ? this.takeNewest(reply, cap) : this.takeMore(reply);
  }

  takeNewest({ from, to, records }, cap) {
    this.records = [];
    this.end = to;
    this.takeBefore(from, records);
    this.short = cap < CAP && from > 0 && this.pageMessages < PAGE;
    return { news: "page", records };
  }

  takeMore({ to, records }) {
    this.end = to;
    if (!records.length) return NO_NEWS;
    this.records.push(...records);
    if (this.keepAll || this.records.length <= KEEP) return { news: "more", records };
    this.records = this.records.slice(-HELD_AFTER_TRIM);
    this.start = this.records[0].off;
    return { news: "page", records: this.records };
  }

  takeBefore(from, records) {
    this.start = from;
    this.records = [...records, ...this.records];
    this.pageMessages = messagesIn(records);
    this.short = false;
  }

  async back(messages, bytes) {
    if (!this.path || !this.start) return false;
    const reply = await this.ask("start", "before", this.start, messages, bytes);
    if (reply.state !== "read") return false;
    this.takeBefore(reply.from, reply.records);
    return true;
  }

  earlier() {
    return this.back(PAGE, CAP);
  }

  earlierTo(off) {
    return this.back(NO_LIMIT, this.start - off + 1);
  }

  async laterTo(off) {
    const { end } = this;
    const reply = await this.ask("end", "through", end, off);
    if (reply.state !== "read" || reply.to <= end) return false;
    this.end = reply.to;
    this.records = [...this.records, ...reply.records];
    return true;
  }

  joinBefore(earlier) {
    this.takeBefore(earlier.start, earlier.records);
  }

  async results(offs) {
    if (!this.path || !offs.length) return new Map();
    const { stdout } = await this.run(["lines", this.path, ...offs.map(String)]);
    return linesOf(stdout);
  }
}
