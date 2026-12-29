import { isPositive } from "./compare.js";

export const SOURCES = ["jira", "gitlab", "github"];
export const REMOTES_TTL = 3600000;
const MIN = 60000;

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const num = (v, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);

export const emptySnapshot = () => ({
  version: 1, at: 0, sources: {}, issues: [], mrs: [],
  remotes: { at: 0, map: {}, key: "" }, seen: { at: null, mrs: {}, issues: [] }, epics: {},
});

function sourceOf(v) {
  if (!isObj(v)) return null;
  const out = { at: num(v.at), error: typeof v.error === "string" ? v.error : null, connected: v.connected === true };
  if (typeof v.okAt === "number" && Number.isFinite(v.okAt)) out.okAt = v.okAt;
  return out;
}

const items = (v) => (Array.isArray(v) ? v.filter((x) => isObj(x) && SOURCES.includes(x.source)) : []);

function rawOf(text) {
  if (typeof text !== "string" || !text) return null;
  let raw;
  try { raw = JSON.parse(text); } catch { return null; }
  return isObj(raw) && raw.version === 1 ? raw : null;
}

function sourcesOf(raw) {
  const sources = {};
  for (const k of SOURCES) { const s = sourceOf(raw.sources?.[k]); if (s) sources[k] = s; }
  return sources;
}

function remotesOf(raw) {
  const rem = isObj(raw.remotes) ? raw.remotes : {};
  const map = {};
  if (isObj(rem.map)) for (const [f, r] of Object.entries(rem.map)) if (typeof r === "string") map[f] = r;
  return { at: num(rem.at), map, key: typeof rem.key === "string" ? rem.key : "" };
}

function seenOf(raw) {
  const seen = isObj(raw.seen) ? raw.seen : {};
  const mrs = {};
  if (isObj(seen.mrs)) for (const [id, m] of Object.entries(seen.mrs)) if (isObj(m)) mrs[id] = { head: m.head ?? null, notes: num(m.notes) };
  return { at: num(seen.at, null), mrs, issues: Array.isArray(seen.issues) ? seen.issues.filter((k) => typeof k === "string") : [] };
}

const EPIC_TEXTS = ["ref", "source", "key", "title", "url"];

function epicOf(ref, v) {
  if (!isObj(v) || v.ref !== ref || !EPIC_TEXTS.every((k) => typeof v[k] === "string") || !Array.isArray(v.items)) return null;
  if (typeof v.at !== "number" || !Number.isFinite(v.at) || (v.error !== null && typeof v.error !== "string")) return null;
  return { ...v, items: v.items.filter((i) => isObj(i) && typeof i.key === "string") };
}

function epicsOf(raw) {
  const out = {};
  if (!isObj(raw.epics)) return out;
  for (const [ref, v] of Object.entries(raw.epics)) {
    const epic = epicOf(ref, v);
    if (epic) out[ref] = epic;
  }
  return out;
}

export function mergeEpics(prev, fetched, pinned) {
  const out = {};
  for (const ref of Array.isArray(pinned) ? pinned : []) {
    const epic = fetched?.[ref] ?? prev?.[ref];
    if (epic) out[ref] = epic;
  }
  return out;
}

export function parseTasks(text) {
  const raw = rawOf(text);
  if (!raw) return emptySnapshot();
  return { version: 1, at: num(raw.at), sources: sourcesOf(raw), issues: items(raw.issues), mrs: items(raw.mrs),
    remotes: remotesOf(raw), seen: seenOf(raw), epics: epicsOf(raw) };
}

export const serializeTasks = (snapshot) => `${JSON.stringify({ ...snapshot, version: 1 }, null, 1)}\n`;

export const neverFetched = (snap) => !(snap.at > 0 || snap.issues.length || snap.mrs.length);

export function refreshDue(snapshot, config, now, request, shown = true) {
  const at = num(snapshot?.at);
  const asked = typeof request === "number" ? request : request?.at;
  if (typeof asked === "number" && Number.isFinite(asked) && asked > at) return true;
  if (!shown) return false;
  const every = config?.trackers?.refresh ?? 15;
  if (!isPositive(every)) return false;
  return now - at >= every * MIN;
}

export function mergeFetch(prev, result) {
  const sources = {}, issues = [], mrs = [];
  for (const k of SOURCES) {
    const s = result?.sources?.[k];
    const kept = s ? sourceAfter(prev?.sources?.[k], s) : prev?.sources?.[k];
    if (kept) sources[k] = kept;
    const from = itemsFrom(prev, result, s);
    if (from) {
      issues.push(...(from.issues ?? []).filter((i) => i.source === k));
      mrs.push(...(from.mrs ?? []).filter((m) => m.source === k));
    }
  }
  return { sources, issues, mrs };
}

const failed = (s) => s.connected && s.error != null;

function sourceAfter(before, s) {
  const out = { at: s.at, error: s.error ?? null, connected: s.connected === true };
  if (s.connected && !failed(s)) out.okAt = s.at;
  else if (before?.okAt != null) out.okAt = before.okAt;
  return out;
}

function itemsFrom(prev, result, s) {
  if (!s || failed(s)) return prev;
  return s.connected ? result : null;
}

export function remoteFolders(config) {
  const all = (config?.worlds ?? []).flatMap((w) => w.projects ?? []).flatMap((p) => [p.folder, ...(p.repos ?? [])]);
  return [...new Set(all.filter((f) => typeof f === "string" && f))].sort();
}

export function remotesDue(remotes, folders, now) {
  if (!remotes || !isPositive(remotes.at)) return true;
  if (now - remotes.at >= REMOTES_TTL || remotes.at > now) return true;
  return remotes.key !== folders.join("\n");
}

export function stateOf(snapshot, { boot, busy, connected, badge }) {
  const sources = {};
  for (const k of SOURCES) sources[k] = { connected: connected?.[k] === true, error: snapshot?.sources?.[k]?.error ?? null };
  return { boot, at: num(snapshot?.at), busy: busy === true, sources, badge };
}

export function dropSource(snapshot, key, now) {
  const prev = snapshot.sources?.[key];
  return {
    ...snapshot,
    sources: { ...snapshot.sources, [key]: { at: now, error: null, connected: false, ...(prev?.okAt != null ? { okAt: prev.okAt } : {}) } },
    issues: snapshot.issues.filter((i) => i.source !== key),
    mrs: snapshot.mrs.filter((m) => m.source !== key),
  };
}

export function failSources(snapshot, keys, now) {
  const sources = { ...snapshot.sources };
  for (const k of keys) {
    const prev = snapshot.sources?.[k];
    sources[k] = { at: now, error: "refresh failed", connected: true, ...(prev?.okAt != null ? { okAt: prev.okAt } : {}) };
  }
  return { ...snapshot, at: now, sources };
}
