import { setShared, shared } from "herdr";
import { REPORT_KEEP_MS } from "../lib/coordinator-report.js";
import { parseKept, serializeKept, withoutRun } from "../lib/reports-kept.js";
import { readReportsKept, writeReportsKept } from "../io.js";
import { saveInTurn } from "./save-in-turn.js";
import { REPORTS_WAITING } from "./shared.js";

const REPORTS = "reports waiting";

const fromReload = (entry, now) => ({ ...entry, ...(entry.wake?.item ? { wake: { ...entry.wake, at: now } } : {}), until: now + REPORT_KEEP_MS });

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
  const now = Date.now(), fromShared = shared(REPORTS_WAITING);
  view.reportsWaiting = (fromShared ?? []).map((entry) => fromReload(entry, now));
  view.isHerdrFresh = fromShared === null;
  view.reportsKept = [...view.reportsWaiting];
  view.areReportsRead = false;
  view.reportsOnDisk = null;
}

export async function takeFromDisk(view) {
  const text = await readReportsKept().catch(() => undefined);
  if (text === undefined) return;
  const now = Date.now(), fromDisk = view.isHerdrFresh ? parseKept(text, now).map((entry) => fromReload(entry, now)) : [];
  view.reportsOnDisk = text;
  view.areReportsRead = true;
  if (!fromDisk.length) return;
  view.reportsWaiting = [...fromDisk, ...view.reportsWaiting];
  await keepWaiting(view, true);
}
