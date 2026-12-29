import { rowsOf } from "../lib/history.js";
import { readStore, sideIds } from "../io.js";
import { quietly } from "./history-paging.js";

export const NO_CONFIG = Object.freeze({ worlds: [] });

export async function storedNames() {
  const records = (await quietly(readStore, null))?.records ?? {};
  return new Map(Object.entries(records).filter(([, r]) => r.name || r.task).map(([id, r]) => [id, { name: r.name, task: r.task }]));
}

export async function historyBasics() {
  const [names, side] = await Promise.all([storedNames(), quietly(sideIds, new Set())]);
  return { names, sideIds: side };
}

export function historyRowsOf(held, ctx) {
  return rowsOf(held.convs, { ...ctx, config: ctx.config ?? NO_CONFIG, hits: held.hits, counts: held.counts, words: held.words,
    inFiles: held.inFiles });
}
