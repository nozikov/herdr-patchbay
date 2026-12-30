export const slateAt = (slates, addr, now) => (Array.isArray(slates) ? slates : []).find((s) => s?.address === addr && now < s.until) ?? null;

const HOLDING_PHASES = new Set(["clear", "update"]);
export const holdsWords = (slate) => HOLDING_PHASES.has(slate?.phase);
export const isUpdating = (slate) => slate?.phase === "update";

export const WROTE_KEPT_MS = 3600000;

export function withWrote(all, addr, now) {
  const fresh = Object.entries(all ?? {}).filter(([, at]) => now - at < WROTE_KEPT_MS);
  return { ...Object.fromEntries(fresh), [addr]: now };
}

export const wroteOver = (all, slate) => (all?.[slate.address] ?? 0) >= slate.at;
