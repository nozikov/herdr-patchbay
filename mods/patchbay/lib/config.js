import { TRACKER_DEFAULTS } from "./tasks.js";
import { MESSAGES } from "./trackers.js";
import { validRepoEntry } from "./tracker-base.js";
import { parseCoordinator } from "./coordinator-settings.js";
import { parseSessionStarts } from "./session-starts.js";
import { ACCESS, ASK } from "./access.js";
import { epicNames, epicRefs } from "./epic-ref.js";
import { SLEEP_AFTER, SLEEP_AFTER_DEFAULT } from "./sleep-after.js";
import { PICTURES_AT, isPictureName } from "./world-mark.js";
import { BROWSERS, DEFAULT_LINK_BROWSERS } from "./link-browsers.js";

const LANGUAGES = ["en", "ru"];
const THEMES = ["system", "light", "dark"];
const AGENTS = ["claude", "codex", "opencode"];
const TYPES = ["code-work", "code-product", "no-git"];
const GROUPINGS = ["auto", "always", "never"];
const DENSITIES = ["normal", "compact"];
const STARTUPS = ["nothing", "last", "waiting"];
const START_TABS = ["last", "worlds", "status"];
const QUEUE_ORDERS = ["oldest", "newest"];
const parseLinkBrowsers = (chosen) => (Array.isArray(chosen) ? BROWSERS.map((b) => b.key).filter((k) => chosen.includes(k)) : [...DEFAULT_LINK_BROWSERS]);
const VIEWS = ["terminal", "chat"];

export const HUES = Object.freeze([305, 275, 250, 210, 335, 185, 155, 65, 35, 125, 95, 5]);

function makeDefault() {
  return {
    version: 1,
    language: "en",
    theme: "dark",
    defaultAgent: "claude",
    defaultAgentChosen: false,
    lastAgent: "",
    access: ASK,
    density: "normal",
    startup: "nothing", sleepAfter: SLEEP_AFTER_DEFAULT,
    sidebar: {
      expandOnlyCurrent: true, hidePreviews: false, startTab: "last",
      queueOrder: "oldest", grouping: "auto", highlightUntilOpened: true,
    },
    chat: { defaultView: "terminal", defaultModel: "", defaultEffort: "", quickAsks: false, linkBrowsers: DEFAULT_LINK_BROWSERS },
    coordinator: parseCoordinator(),
    sessionStarts: parseSessionStarts(),
    notices: { keep: 10, merge: true },
    worlds: [],
    trackers: parseTrackers(undefined, "en"),
  };
}

function deepFreeze(o) {
  for (const v of Object.values(o)) if (v && typeof v === "object") deepFreeze(v);
  return Object.freeze(o);
}


const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const pick = (v, allowed, dflt) => (allowed.includes(v) ? v : dflt);
const str = (v, dflt = "") => (typeof v === "string" ? v : dflt);

const REF = /^(?![-/])(?!.*\.\.)(?!.*\/\/)[A-Za-z0-9._/-]+$/;
export const goodRef = (r) => REF.test(r) && !r.endsWith("/") && !r.endsWith(".") && !r.endsWith(".lock");
const bool = (v, dflt) => (typeof v === "boolean" ? v : dflt);

function normPath(p, home) {
  if (typeof p !== "string" || p === "") return "";
  let out = p;
  const h = home.length > 1 ? home.replace(/\/+$/, "") : home;
  if (out === "~") out = h;
  else if (out.startsWith("~/")) out = h + out.slice(1);
  out = out.replace(/\/+$/, "");
  return out;
}

function pathList(v, home) {
  if (!Array.isArray(v)) return [];
  return v.map((p) => normPath(p, home)).filter(Boolean);
}

function parseProject(p, home) {
  return {
    id: str(p.id),
    name: str(p.name),
    type: pick(p.type, TYPES, "code-product"),
    folder: normPath(p.folder, home),
    repos: pathList(p.repos, home),
    worktreeRoots: pathList(p.worktreeRoots, home),
    baseBranch: goodRef(str(p.baseBranch).trim()) ? str(p.baseBranch).trim() : null,
    grouping: pick(p.grouping, GROUPINGS, null),
  };
}

function parseWorld(w, home) {
  return {
    id: str(w.id),
    name: str(w.name),
    hue: typeof w.hue === "number" && Number.isFinite(w.hue) ? w.hue : 0,
    ...(isPictureName(w.picture) ? { pic: `${PICTURES_AT}/${w.picture}` } : {}),
    collapsed: bool(w.collapsed, false),
    projects: Array.isArray(w.projects) ? w.projects.filter(isObj).map((p) => parseProject(p, home)) : [],
  };
}

const FRESH_DAYS = [7, 14, 30];
const REFRESH = [0, 5, 15];

export function addressOf(v) {
  const s = str(v).trim().replace(/\/+$/, "");
  const m = /^(https?):\/\/([^\s/:?#@]+)(?::\d{1,5})?(?:\/[^\s?#]*)?$/i.exec(s);
  if (!m) return null;
  const local = ["localhost", "127.0.0.1"].includes(m[2].toLowerCase());
  return m[1].toLowerCase() === "https" || local ? s : null;
}
function names(v, dflt) {
  if (!Array.isArray(v)) return [...dflt];
  const out = v.filter((s) => typeof s === "string").map((s) => s.trim()).filter(Boolean);
  return out.length ? out : [...dflt];
}

function parseTrackers(v, language) {
  const t = isObj(v) ? v : {};
  const cols = isObj(t.columns) ? t.columns : {};
  const msgs = isObj(t.messages) ? t.messages : {};
  const dm = MESSAGES[language] ?? MESSAGES.en;
  const first = (k) => (typeof msgs[k] === "string" ? msgs[k].trim() && msgs[k] : dm[k]);
  const idea = (k) => (str(msgs[k]).trim() ? msgs[k] : dm[k]);
  return {
    jira: { url: addressOf(isObj(t.jira) ? t.jira.url : null) },
    gitlab: { url: addressOf(isObj(t.gitlab) ? t.gitlab.url : null) },
    reviewRepos: Array.isArray(t.reviewRepos)
      ? [...new Set(t.reviewRepos.filter((s) => typeof s === "string").map((s) => s.trim()).filter(validRepoEntry))] : [],
    epics: epicRefs(t.epics),
    epicNames: epicNames(t.epicNames),
    freshDays: pick(t.freshDays, FRESH_DAYS, TRACKER_DEFAULTS.freshDays),
    refresh: pick(t.refresh, REFRESH, TRACKER_DEFAULTS.refresh),
    columns: {
      doing: names(cols.doing, TRACKER_DEFAULTS.columns.doing),
      todo: names(cols.todo, TRACKER_DEFAULTS.columns.todo),
      blocked: names(cols.blocked, TRACKER_DEFAULTS.columns.blocked),
    },
    messages: { start: first("start"), review: first("review"), estimate: first("estimate"), ideaIssue: idea("ideaIssue") },
  };
}

export const DEFAULT_CONFIG = deepFreeze(makeDefault());
export const NOTICE_KEEPS = Object.freeze([5, 10, 30, 0]);

function parseNotices(raw) {
  const n = isObj(raw) ? raw : {};
  return { keep: NOTICE_KEEPS.includes(n.keep) ? n.keep : 10, merge: bool(n.merge, true) };
}

export function parseConfig(text, home) {
  let raw;
  try {
    raw = JSON.parse(text);
  } catch {
    return makeDefault();
  }
  if (!isObj(raw)) return makeDefault();
  try {
    const sb = isObj(raw.sidebar) ? raw.sidebar : {};
    const chat = isObj(raw.chat) ? raw.chat : {};
    const language = pick(raw.language, LANGUAGES, "en");
    return {
      version: 1,
      language,
      theme: pick(raw.theme, THEMES, "dark"),
      defaultAgent: pick(raw.defaultAgent, AGENTS, "claude"),
      defaultAgentChosen: AGENTS.includes(raw.defaultAgent),
      lastAgent: str(raw.lastAgent),
      access: pick(raw.access, ACCESS, ASK),
      density: pick(raw.density, DENSITIES, "normal"),
      startup: pick(raw.startup, STARTUPS, "nothing"),
      sleepAfter: pick(raw.sleepAfter, SLEEP_AFTER, SLEEP_AFTER_DEFAULT),
      sidebar: {
        expandOnlyCurrent: bool(sb.expandOnlyCurrent, true),
        hidePreviews: bool(sb.hidePreviews, false),
        startTab: pick(sb.startTab === "agents" ? "status" : sb.startTab, START_TABS, "last"),
        queueOrder: pick(sb.queueOrder, QUEUE_ORDERS, "oldest"),
        grouping: pick(sb.grouping, GROUPINGS, "auto"),
        highlightUntilOpened: bool(sb.highlightUntilOpened, true),
      },
      chat: {
        defaultView: pick(chat.defaultView, VIEWS, "terminal"),
        defaultModel: str(chat.defaultModel),
        defaultEffort: str(chat.defaultEffort),
        quickAsks: bool(chat.quickAsks, false),
        linkBrowsers: parseLinkBrowsers(chat.linkBrowsers),
      },
      coordinator: parseCoordinator(raw.coordinator),
      sessionStarts: parseSessionStarts(raw.sessionStarts, raw.coordinator, raw.access),
      notices: parseNotices(raw.notices),
      worlds: Array.isArray(raw.worlds) ? raw.worlds.filter(isObj).map((w) => parseWorld(w, home)) : [],
      trackers: parseTrackers(raw.trackers, language),
    };
  } catch {
    return makeDefault();
  }
}

function covers(root, cwd) {
  return cwd === root || cwd.startsWith(root === "/" ? "/" : `${root}/`);
}

export function projectForCwd(config, cwd) {
  if (typeof cwd !== "string") return null;
  const path = cwd.length > 1 ? cwd.replace(/\/+$/, "") : cwd;
  let best = null;
  let bestLen = -1;
  for (const world of config.worlds) {
    for (const project of world.projects) {
      for (const root of [project.folder, ...project.repos, ...project.worktreeRoots]) {
        if (root && root.length > bestLen && covers(root, path)) {
          best = { worldId: world.id, projectId: project.id };
          bestLen = root.length;
        }
      }
    }
  }
  return best;
}
