import { editConfig } from "./json-edit.js";
import { EPIC_TITLE_WORDS } from "./tasks.js";

const SEG = "[\\w.-]+";
const JIRA_KEY = "[A-Z][A-Z0-9_]*-\\d+";
const GITHUB = new RegExp(`^(?:github:)?(${SEG})/(${SEG})#([1-9]\\d*)$`);
const GITHUB_URL = new RegExp(`^https://github\\.com/(${SEG})/(${SEG})/issues/([1-9]\\d*)/?$`);
const JIRA = new RegExp(`^jira:(${JIRA_KEY})$`);
const JIRA_TYPED = new RegExp(`^(${JIRA_KEY})$`, "i");
const JIRA_URL = new RegExp(`^https?://[^\\s/]+/browse/(${JIRA_KEY})/?$`, "i");
const TAG = /^\[[^\]]*\]\s*/;
const EPIC_WORD = new RegExp(`^(?:${EPIC_TITLE_WORDS.join("|")})\\s*:\\s*`, "i");
const TAB_MAX = 24;
export const OWN_NAME_MAX = 40;

const github = (owner, repo, n) => ({ ref: `github:${owner}/${repo}#${n}`, source: "github", key: `${owner}/${repo}#${n}`, owner, repo, n: Number(n) });
const jira = (key) => ({ ref: `jira:${key}`, source: "jira", key });

export function parseEpicRef(text) {
  if (typeof text !== "string") return null;
  const s = text.trim();
  const gh = GITHUB.exec(s) ?? GITHUB_URL.exec(s);
  if (gh) return github(gh[1], gh[2], gh[3]);
  const jr = JIRA.exec(s) ?? JIRA_TYPED.exec(s) ?? JIRA_URL.exec(s);
  return jr ? jira(jr[1].toUpperCase()) : null;
}

export function epicRefs(list) {
  if (!Array.isArray(list)) return [];
  const refs = list.map((x) => parseEpicRef(x)?.ref).filter(Boolean);
  return [...new Set(refs)];
}

const capital = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

export const epicTitle = (title) => capital(String(title ?? "").trim().replace(TAG, "").replace(EPIC_WORD, ""));

export function tabName(title) {
  const head = epicTitle(title);
  const name = head.split(/[(:]/)[0].trim() || head;
  return name.length > TAB_MAX ? `${name.slice(0, TAB_MAX - 1).trimEnd()}…` : name;
}

export function listKey(ref) {
  const p = parseEpicRef(ref);
  if (!p) return String(ref ?? "");
  return p.source === "github" ? `${p.repo}#${p.n}` : p.key;
}

export const withEpics = (raw, refs) => editConfig(raw, ["trackers", "epics"], refs.length ? refs : undefined);

export function ownName(text, auto) {
  const name = typeof text === "string" ? text.trim().slice(0, OWN_NAME_MAX).trimEnd() : "";
  return name && name !== auto ? name : null;
}

export function epicNames(v) {
  if (v === null || typeof v !== "object" || Array.isArray(v)) return {};
  const out = {};
  for (const [k, name] of Object.entries(v)) {
    const ref = parseEpicRef(k)?.ref, own = ownName(name, null);
    if (ref && own) out[ref] = own;
  }
  return out;
}

export const withEpicName = (raw, ref, name) => editConfig(raw, ["trackers", "epicNames", ref], name ?? undefined);
