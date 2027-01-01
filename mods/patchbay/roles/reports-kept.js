import { setShared, shared } from "herdr";
import { REPORT_KEEP_MS } from "../lib/coordinator-report.js";
import { parseKept, returned, serializeKept, withDisk, withoutRun } from "../lib/reports-kept.js";
import { readReportsKept, writeReportsKept } from "../io.js";
import { saveInTurn } from "./save-in-turn.js";
import { REPORTS_WAITING } from "./shared.js";

const REPORTS = "reports waiting";

const fromReload = (entry, now) => ({ ...returned(entry), ...(entry.wake?.item ? { wake: { ...entry.wake, at: now } } : {}), until: now + REPORT_KEEP_MS });

async function writeDown(view) {
  if (!view.areReportsRead) return;
  await saveInTurn(view, REPORTS, async () => {
    const text = serializeKept(view.reportsKept);
    if (text === view.reportsOnDisk) return;
    if (await writeReportsKept(text)) view.reportsOnDisk = text;
  });
}

export function keepWaiting(view, evenIfSame = false) {
  const kept = view.reportsKept ?? [], waiting = view.reportsWaiting.filter((entry) => !entry.ask || entry.out);
  if (!evenIfSame && kept.length === waiting.length && kept.every((entry, i) => entry === waiting[i])) return Promise.resolve();
  view.reportsKept = waiting;
  setShared(REPORTS_WAITING, waiting.map(withoutRun));
  return writeDown(view).catch(() => {});
}

export function takeKept(view) {
  const now = Date.now();
  view.reportsWaiting = (shared(REPORTS_WAITING) ?? []).map((entry) => fromReload(entry, now));
  view.reportsKept = [...view.reportsWaiting];
  view.areReportsRead = false;
  view.reportsOnDisk = null;
}

export async function takeFromDisk(view) {
  const text = await readReportsKept().catch(() => undefined);
  if (text === undefined) return;
  const now = Date.now(), together = withDisk(view.reportsWaiting, parseKept(text, now).map((entry) => fromReload(entry, now)));
  view.reportsOnDisk = text;
  view.areReportsRead = true;
  if (together === view.reportsWaiting) return;
  view.reportsWaiting = together;
  await keepWaiting(view, true);
}
