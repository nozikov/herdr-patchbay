import { isObj } from "./record-base.js";

export const KEPT_MAX_MS = 7 * 86400000;

const isReport = (entry) => isObj(entry) && typeof entry.text === "string" && typeof entry.worldId === "string" && Number.isFinite(entry.at);
const outlivesHerdr = (entry) => isReport(entry) && !entry.wake && !entry.queued && !entry.blockOf && (!entry.ask || Boolean(entry.out));

export const withoutRun = ({ sending: _now, draft: _seen, ...entry }) => entry;
export const serializeKept = (entries) => `${JSON.stringify({ version: 1, reports: entries.filter(outlivesHerdr).map(withoutRun) })}\n`;

export function parseKept(text, now) {
  let raw;
  try { raw = JSON.parse(text); } catch { return []; }
  const reports = Array.isArray(raw?.reports) ? raw.reports.filter(outlivesHerdr) : [];
  return reports.filter(({ at }) => now - at < KEPT_MAX_MS).map((entry) => ({ ...entry, restored: true }));
}

export const waitsForReturn = (entry, now) => entry.restored === true && now - entry.at < KEPT_MAX_MS;
