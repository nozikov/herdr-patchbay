import { isObj } from "./record-base.js";

export const RUNS_KEPT = 50;

export const newRun = ({ sessionId, worldId, auto }, now) => (
  { id: sessionId, world: worldId, auto, startedAt: now, step: null, stepAt: now, endedAt: null, reason: null, cleared: false });

export function parseRuns(text) {
  try {
    const raw = JSON.parse(text);
    return Array.isArray(raw?.runs) ? raw.runs.filter(isObj) : [];
  } catch { return []; }
}

export const serializeRuns = (runs) => JSON.stringify({ version: 1, runs: runs.slice(-RUNS_KEPT) }, null, 1);
