import { setShared, shared } from "herdr";
import { unknownTo, withoutRun } from "../lib/reports-kept.js";
import { isRunner, keepLease, leaderSince, letLeaseGo, mayRun, takeLease } from "./queue-lease.js";
import { isAllOnDisk, takeFromDisk, takeKept, takeShared } from "./reports-kept.js";
import { REPORTS_HANDED } from "./shared.js";

const handed = () => shared(REPORTS_HANDED) ?? [];
const isLocal = (entry) => Boolean(entry.ask);
const isOwnNews = (entry) => !isLocal(entry) && !entry.published && !entry.queued;

export function leadNow(view) {
  if (!view.leadsReports) takeShared(view);
  view.leadsReports = true;
  const news = handed();
  if (!news.length) return;
  view.reportsWaiting = [...view.reportsWaiting, ...unknownTo(view.reportsWaiting, news)];
  setShared(REPORTS_HANDED, []);
}

function forgetOthers(view) {
  if (leaderSince(view) >= view.reportsTakenAt) view.reportsWaiting = view.reportsWaiting.filter((entry) => isLocal(entry) || isOwnNews(entry));
}

export function handOver(entries) {
  const news = unknownTo(handed(), entries).map(withoutRun);
  if (news.length) setShared(REPORTS_HANDED, [...handed(), ...news]);
}

export function claimLead(view) {
  if (isRunner(view)) keepLease(view);
  else {
    view.leadsReports = false;
    if (!mayRun(view)) return false;
    forgetOthers(view);
    if (leaderSince(view)) view.takeQueueOver().catch(() => {});
    else takeLease(view);
  }
  leadNow(view);
  return true;
}

const isWorkLeft = (view) => view.leadsReports || view.queue?.items.length > 0 || view.reportsWaiting.some((entry) => !isLocal(entry));

export function settleLead(view, cx) {
  if (!view.areReportsRead && mayRun(view)) cx.spawn(() => takeFromDisk(view));
  if (!isWorkLeft(view)) return;
  forgetOthers(view);
  if (claimLead(view)) return;
  handOver(view.reportsWaiting.filter(isOwnNews));
  view.reportsWaiting = view.reportsWaiting.filter(isLocal);
}

export function restOrKeep(view) {
  if (!view.leadsReports || view.reportsWaiting.length || handed().length || !isAllOnDisk(view) || !view.queue || view.queue.items.length) return;
  view.leadsReports = false;
  letLeaseGo(view);
}

export function beginReports(view) {
  takeKept(view);
  view.leadsReports = false;
  if (view.reportsWaiting.length && mayRun(view)) takeLease(view);
}
