export const DAY = 86400000;
export const PER_PAGE = 100;
export const MAX_ENRICHED = 20;

export const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
export const str = (v) => (typeof v === "string" ? v : "");
const colonOffset = (s) => s.replace(/([+-]\d\d)(\d\d)$/, "$1:$2");
export const time = (v) => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v !== "string") return null;
  const t = Date.parse(colonOffset(v));
  return Number.isFinite(t) ? t : null;
};
export const base = (url) => String(url ?? "").replace(/\/+$/, "");

const SEG = "[\\w.-]+";
const GITLAB_ENTRY = new RegExp(`^gitlab:${SEG}(?:/${SEG})+$`);
const GITHUB_ENTRY = new RegExp(`^github:${SEG}/(?:${SEG}|\\*)$`);
export const validRepoEntry = (s) => typeof s === "string" && (GITLAB_ENTRY.test(s) || GITHUB_ENTRY.test(s));

export function reviewTargets(list) {
  const out = { gitlab: [], github: [] };
  for (const item of Array.isArray(list) ? list : []) {
    const e = typeof item === "string" ? item.trim() : "";
    if (!validRepoEntry(e)) continue;
    if (e.startsWith("gitlab:")) { out.gitlab.push(e.slice(7)); continue; }
    const [owner, name] = e.slice(7).split("/");
    out.github.push({ owner, name: name === "*" ? null : name });
  }
  return out;
}
