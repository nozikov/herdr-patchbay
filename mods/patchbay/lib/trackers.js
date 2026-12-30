import { PER_PAGE, isObj, str, time, base } from "./tracker-base.js";
import { trackerPriority } from "./priority.js";
import { oneLine } from "./activity.js";

export const MESSAGES = {
  en: {
    start: "{url}",
    review: "{url}",
    estimate: "{url}",
    ideaIssue: "Create an issue in this project's tracker for this idea, then tell me its link. Do not change any code.\n\nTitle: {title}\n{body}",
  },
  ru: {
    start: "{url}",
    review: "{url}",
    estimate: "{url}",
    ideaIssue: "Заведи issue в трекере этого проекта по этой идее и пришли ссылку на неё. Код не меняй.\n\nЗаголовок: {title}\n{body}",
  },
};

export const FIRST_MESSAGE_KEYS = Object.freeze(["start", "review", "estimate"]);

export const fillMessage = (tpl, vars) =>
  String(tpl ?? "").replace(/\{(key|title|url|branch|body)\}/g, (_, k) => String(vars?.[k] ?? ""));

export function redact(text) {
  return String(text ?? "")
    .replace(/Bearer\s+\S+/gi, "Bearer ***")
    .replace(/\b(gh[pousr]_|github_pat_|glpat-)[A-Za-z0-9_-]+/g, "***")
    .replace(/(PRIVATE-TOKEN|Authorization)\s*[:=]\s*\S+/gi, "$1: ***");
}
export function scrub(text, ...tokens) {
  let out = String(text ?? "");
  for (const t of tokens) {
    if (typeof t !== "string" || t.length < 4) continue;
    for (const v of new Set([t, JSON.stringify(t).slice(1, -1), encodeURIComponent(t)])) out = out.split(v).join("***");
  }
  return out;
}
const short = (s, n = 100) => oneLine(redact(s), n);
function messageOf(body) {
  const text = String(body ?? "");
  try {
    const j = JSON.parse(text);
    const m = j?.message ?? j?.error_description ?? j?.error ?? j?.errorMessages?.[0] ?? null;
    if (typeof m === "string") return m;
    if (isObj(m)) return JSON.stringify(m);
  } catch {}
  return text.trimStart().startsWith("<") ? "" : text;
}
export function trackerError(status, bodyText) {
  const head = { 400: "bad request", 401: "token rejected", 403: "access denied", 404: "not found", 429: "too many requests" }[status]
    ?? (status >= 500 ? "server error" : "error");
  const msg = short(messageOf(bodyText));
  return `${head} (${status})${msg ? `: ${msg}` : ""}`;
}
export const networkError = (e) => `no response${e?.message ? `: ${short(e.message)}` : ""}`;

export function ghError(code, stderr) {
  const s = String(stderr ?? "");
  if (code === 127 || /not found|ENOENT|no such file/i.test(s)) return { error: "gh not found", connected: false };
  if (/auth login|not logged|HTTP 401|bad credentials/i.test(s)) return { error: "gh is not signed in", connected: false };
  return { error: `gh failed (${code})${short(s) ? `: ${short(s)}` : ""}`, connected: true };
}

export function remoteKey(remoteUrl) {
  const s = String(remoteUrl ?? "").trim();
  if (!s) return null;
  let host, path;
  const url = /^[a-z][a-z0-9+.-]*:\/\/(?:[^@/]*@)?([^/:]+)(?::\d*)?\/(.+)$/i.exec(s);
  const scp = /^(?:[^@/\s]+@)?([^/:\s]+):(?!\/)(.+)$/.exec(s);
  if (url) [, host, path] = url;
  else if (scp) [, host, path] = scp;
  else return null;
  path = path.replace(/\/+$/, "").replace(/\.git$/i, "").replace(/^\/+/, "");
  return host && path ? `${host}/${path}`.toLowerCase() : null;
}

const JIRA_JQL = "assignee=currentUser() AND resolution=Unresolved";
const JIRA_FIELDS = "summary,status,issuetype,parent,updated,created,priority";
export function jiraRequest(cfg) {
  const url = `${base(cfg?.url)}/rest/api/2/search?jql=${encodeURIComponent(JIRA_JQL)}&fields=${JIRA_FIELDS}&maxResults=${PER_PAGE}`;
  return { url, headers: (token) => ({ Authorization: `Bearer ${token}`, Accept: "application/json" }) };
}

export function parseJira(json, baseUrl) {
  const b = base(baseUrl);
  return (Array.isArray(json?.issues) ? json.issues : []).filter((i) => isObj(i) && str(i.key)).map((i) => {
    const f = isObj(i.fields) ? i.fields : {};
    return {
      source: "jira", key: i.key, title: str(f.summary), url: `${b}/browse/${i.key}`, status: str(f.status?.name),
      type: str(f.issuetype?.name), parent: str(f.parent?.key) || null, repo: null,
      updatedAt: time(f.updated) ?? 0, createdAt: time(f.created) ?? 0, ...trackerPriority(f.priority),
    };
  });
}

export function dedupe(list, keyOf) {
  const seen = new Map();
  for (const x of list) {
    const k = keyOf(x);
    if (!seen.has(k)) seen.set(k, x);
    else if (x.mine && !seen.get(k).mine) seen.set(k, { ...seen.get(k), mine: true });
  }
  return [...seen.values()];
}
