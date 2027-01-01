import { shared, setShared } from "herdr";
import { missedLines, withMissed } from "../lib/reports-missed.js";
import { undeliveredLines } from "../lib/reports-kept.js";
import { REPORTS_MISSED, REPORTS_WAITING } from "./shared.js";

export function noteMissed(entry, target) {
  const { worldId, text } = entry, now = Date.now();
  setShared(REPORTS_MISSED, withMissed(shared(REPORTS_MISSED), { worldId, text, to: target?.id ?? null, at: now }, now));
}

export function missedFor(worldId, asker) {
  const lines = [...undeliveredLines(shared(REPORTS_WAITING), { worldId, asker }) ?? [], ...missedLines(shared(REPORTS_MISSED), { worldId, asker, now: Date.now() }) ?? []];
  return lines.length ? lines : null;
}
