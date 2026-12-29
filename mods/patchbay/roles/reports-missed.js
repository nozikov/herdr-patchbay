import { shared, setShared } from "herdr";
import { missedLines, withMissed } from "../lib/reports-missed.js";
import { REPORTS_MISSED } from "./shared.js";

export function noteMissed(entry, target) {
  const { worldId, text } = entry, now = Date.now();
  setShared(REPORTS_MISSED, withMissed(shared(REPORTS_MISSED), { worldId, text, to: target?.id ?? null, at: now }, now));
}

export const missedFor = (worldId, asker) => missedLines(shared(REPORTS_MISSED), { worldId, asker, now: Date.now() });
