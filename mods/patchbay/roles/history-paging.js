import { PAGE } from "../lib/history.js";
import { moreLogs } from "../io.js";

export const NEAR_END = 10;

export async function quietly(read, fallback) {
  try { return (await read()) ?? fallback; } catch { return fallback; }
}

export const noPage = () => ({ convs: [], hits: new Map(), counts: new Map(), rest: [] });
export const failedPage = () => ({ ...noPage(), failed: true });

export const grown = (held, page) => ({ ...held, convs: [...held.convs, ...page.convs], hits: new Map([...held.hits, ...page.hits]),
  counts: new Map([...held.counts, ...page.counts]), rest: page.rest, failed: Boolean(held.failed || page.failed) });

export const historyPagingMethods = {
  historyPhase() {
    const hw = this.hw;
    if (hw.state !== "idle" || hw.rows.length) return hw.state;
    if (this.historyHasMore()) return "searching";
    return hw.held?.failed ? "failed" : "idle";
  },

  historyHasMore() {
    return Boolean(this.hw.held?.rest?.length);
  },

  historyFill(cx) {
    const hw = this.hw, held = hw.held, seq = hw.seq;
    if (hw.closed || hw.running || !this.historyHasMore() || hw.rows.length >= hw.wanted) return;
    const stale = () => hw.held !== held || hw.seq !== seq || hw.closed;
    hw.running = true;
    cx.spawn(async (cx) => {
      const page = await quietly(() => moreLogs(held, { stale }), null);
      hw.running = false;
      this.historyNext(cx);
      if (stale()) this.historyFill(cx);
      else this.historyGrown(grown(held, page ?? failedPage()), cx);
    });
  },

  historyGrown(held, cx) {
    const hw = this.hw;
    hw.held = held;
    if (!held.words.length) hw.recent = held;
    this.historyRefilter(cx);
    this.historyFill(cx);
  },

  historyNear(index, cx) {
    const hw = this.hw;
    if (!this.historyHasMore() || index < hw.rows.length - NEAR_END) return;
    hw.wanted = hw.rows.length + PAGE;
    this.historyFill(cx);
  },
};
