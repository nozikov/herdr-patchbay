export const DAY = 86400000;
export const IDLE_DAYS = 7;
export const LOUD = { waiting: 3, working: 2, done: 1 };

const JIRA = /(?<![A-Za-z])([A-Za-z]{2,5})-(\d{2,})/g;
const NOT_KEYS = new Set(["issue", "bugfix", "feature", "fix", "hotfix", "release"]);

function jiraIn(text) {
  if (typeof text !== "string") return null;
  for (const m of text.matchAll(JIRA)) if (!NOT_KEYS.has(m[1].toLowerCase())) return `${m[1]}-${m[2]}`.toUpperCase();
  return null;
}

export function taskKeyOf(mr) {
  return jiraIn(mr?.title) ?? jiraIn(mr?.branch);
}

export const norm = (s) => String(s).toLowerCase().replace(/\/+$/, "").replace(/\.git$/, "");

export function lookup(index, item) {
  if (!item?.repo) return null;
  const r = norm(item.repo);
  for (const h of index?.hosts?.[item.source] ?? []) {
    const hit = index.byRemote?.get(`${h}/${r}`);
    if (hit) return hit;
  }
  return pathOnlyHit(index, item, r);
}

export function pathOnlyHit(index, item, r) {
  const others = new Set(Object.entries(index?.hosts ?? {}).filter(([s]) => s !== item.source).flatMap(([, h]) => h));
  const hits = [];
  for (const [k, v] of index?.byRemote ?? []) {
    const host = k.slice(0, -(r.length + 1));
    if (k.endsWith(`/${r}`) && host && !host.includes("/") && !others.has(host)) hits.push(v);
  }
  return hits.length === 1 ? hits[0] : null;
}

export function mrShort(folder, repo) {
  const base = String(folder ?? "").replace(/\/+$/, "").split("/").pop();
  const i = base.lastIndexOf("-");
  if (i > 0 && /^[A-Z][A-Z0-9]{1,5}$/.test(base.slice(i + 1))) return base.slice(i + 1);
  return String(repo ?? "").split("/").pop();
}

export function stripKey(title, key) {
  if (!key || typeof title !== "string") return title;
  const esc = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const rest = title.replace(new RegExp(`^\\s*[\\[(]?${esc}(?![0-9A-Za-z])[\\])]?\\s*[:\\-–—]?\\s*`, "i"), "");
  return rest && rest !== title ? rest : title;
}

export const days = (now, t) => Math.floor((now - t) / DAY);
export const lc = (s) => String(s ?? "").trim().toLowerCase();
export const inList = (list, status) => (list ?? []).some((s) => lc(s) === lc(status));
export const prefixOf = (key) => /^([A-Z][A-Z0-9]*)-\d+$/i.exec(key ?? "")?.[1].toUpperCase() ?? null;
