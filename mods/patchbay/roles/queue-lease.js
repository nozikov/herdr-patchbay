import { shared, setShared } from "herdr";
import { machines } from "./now.js";
import { QUEUE_RUNNER } from "./shared.js";

export const LEASE_MS = 30000;
const RENEW_MS = 10000;
const LOOK_MS = 30000;
export const SETTLE_MS = 15000;

const leaseNow = () => {
  const lease = shared(QUEUE_RUNNER);
  return lease && typeof lease === "object" ? lease : null;
};
const isAlive = (lease) => lease?.busy === true && Math.abs(Date.now() - lease.at) < LEASE_MS;

export const isRunner = (view) => leaseNow()?.token === view.queueToken;
export const mayRun = (view) => isRunner(view) || !isAlive(leaseNow());

export const isHeldForWork = () => leaseNow()?.busy === true;

export function takeLease(view) {
  setShared(QUEUE_RUNNER, { token: view.queueToken, at: Date.now(), busy: true });
}

export function keepLease(view) {
  const lease = leaseNow();
  if (!lease?.busy || Date.now() - lease.at >= RENEW_MS) takeLease(view);
}

export function letLeaseGo(view) {
  if (isRunner(view) && leaseNow().busy) setShared(QUEUE_RUNNER, { token: view.queueToken, at: Date.now(), busy: false });
}

export function runnerIsGone(view) {
  if (Date.now() - (view.queueLookedAt ?? 0) < LOOK_MS) return false;
  view.queueLookedAt = Date.now();
  const lease = leaseNow();
  if (!lease) return view.queue.items.length > 0;
  return lease.busy === true && lease.token !== view.queueToken && !isAlive(lease);
}

export function coreIsReady() {
  const here = machines().find((machine) => machine.name === null);
  return !here || here.layout === "ready";
}

export function canTell(view) {
  if (!coreIsReady()) view.queueSlowAt = Date.now();
  return Date.now() - Math.max(view.queueStart, view.queueSlowAt ?? 0) >= SETTLE_MS;
}
