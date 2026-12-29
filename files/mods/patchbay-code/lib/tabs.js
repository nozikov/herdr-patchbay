import { shownName } from "../kinds.js";

export const REGISTRY = "patchbay.code.tabs";

export function findTab(registry, space, path) {
  return Object.keys(registry ?? {}).find(key => registry[key]?.space === space && registry[key]?.path === path) ?? null;
}

export function tabArgs({ path, root, on, line, space }) {
  const at = Date.now(), token = `${at}-${Math.random().toString(36).slice(2)}`;
  return { mod: "patchbay-code", props: { path, root, on, line, token, at }, name: shownName(path.split("/").pop()), space, focus: true };
}

export const withTab = (registry, key, entry) => ({ ...registry, [key]: entry });
export const withoutTab = (registry, key) => Object.fromEntries(Object.entries(registry ?? {}).filter(([id]) => id !== key));

export const PENDING_MAX_AGE = 30000;

export function pruneTabs(registry, panes, now = Date.now()) {
  if (!panes?.length) return { ...(registry ?? {}) };
  const live = new Set(panes.map(p => p.pane));
  return Object.fromEntries(Object.entries(registry ?? {}).filter(([key, entry]) =>
    entry.tab == null ? Number.isFinite(entry.at) && now - entry.at <= PENDING_MAX_AGE : live.has(key)));
}
