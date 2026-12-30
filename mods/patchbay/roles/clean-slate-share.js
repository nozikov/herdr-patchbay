import { shared, setShared } from "herdr";
import { CLEAN_FIRST_HELD_MS, CLEAN_SETTLE_MS } from "../lib/clean-slate.js";
import { CHAT_WROTE, SLATES } from "./shared.js";

const shownToChat = ({ id, address, at, until, phase, to, asks }) => ({ address, at, until, phase, ...(to ? { id, to } : {}), ...(asks ? { asks } : {}) });

export function shareSlates(view) {
  const now = Date.now();
  view.slatesSettling = (view.slatesSettling ?? []).filter((s) => now < s.until && !view.cleanSlates.has(s.address));
  setShared(SLATES, [...[...view.cleanSlates.values(), ...(view.leftSlates?.values() ?? [])].map(shownToChat), ...view.slatesSettling]);
}

export function clearSharedSlates() {
  if (shared(SLATES)?.length) setShared(SLATES, []);
}

export const ownerWroteSince = (address, at) => (shared(CHAT_WROTE)?.[address] ?? 0) >= at;

export function beginNewTalk(view, run) {
  Object.assign(run.slate, { phase: "clear", until: Date.now() + CLEAN_FIRST_HELD_MS });
  shareSlates(view);
}

export function endSlate(view, run) {
  view.cleanSlates.delete(run.address);
  if (run.cleared) (view.slatesSettling ??= []).push({ ...shownToChat(run.slate), until: Date.now() + CLEAN_SETTLE_MS });
  shareSlates(view);
}
