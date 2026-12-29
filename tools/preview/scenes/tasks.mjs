import { InputState } from "../dom-stub.mjs";
import { imp, both, tr, text, LANG, NOW, handlers } from "./kit.mjs";
import { CFG } from "./fixtures.mjs";

const TX = text("tasks");
const { tasksView } = await imp("ui/tasks.js");
const { buildBoard, repoIndex, boardWorlds } = await imp("lib/tasks.js");
const { TASKS_SIZE } = await imp("roles/shared.js");
const SAMPLE_WINDOW_HEIGHT = 900;
export const TASKS = { width: TASKS_SIZE.width, height: Math.round(TASKS_SIZE.height * SAMPLE_WINDOW_HEIGHT), bg: (tk) => tk.color.canvas };
const H1 = 3600000;
const OPC = "library-core/patrons", SVC = "catalogue-engine/patrons";
const REPOS = { opc: OPC, svc: SVC };
const folderOf = (id) => CFG.worlds.flatMap((w) => w.projects).find((p) => p.id === id).folder;
const T_REMOTES = { [folderOf("patrons")]: `gitlab.ashdown.dev/${OPC}`, [CFG.worlds[0].projects[0].repos[0]]: `gitlab.ashdown.dev/${SVC}`,
  [folderOf("backend")]: "github.com/Eastley/backend", [folderOf("herdr-issues")]: "github.com/nozikov/herdr-issues" };
let mrN = 0;
const tMr = ([iid, repo, title, author, ageMs, overDefaults = {}]) => ({ id: `gl:${++mrN}`, source: "gitlab", iid, repo, title,
  branch: `feature/${title.split(" ")[0]}`, author, updatedAt: NOW - ageMs, head: "h1", notes: 0, mine: false, draft: false,
  reviewedAt: null, reviewedHead: null, url: `https://gitlab.ashdown.dev/${repo}/-/merge_requests/${iid}`, ...overDefaults });
const tIssue = ([key, title, status, hours]) => ({ source: "jira", key, title, status, type: TX.issueType, updatedAt: NOW - hours * H1,
  url: `https://jira.ashdown.dev/browse/${key}` });
const tGh = ([repo, n, title, hours]) => ({ source: "github", key: `${repo}#${n}`, repo, title, status: "open", type: "issue",
  updatedAt: NOW - hours * H1, url: `https://github.com/${repo}/issues/${n}` });
const mrRow = ([iid, repo, title, author, ageHours, { reviewedHours, ...o } = {}]) => tMr([iid, REPOS[repo], title, author, ageHours * H1,
  reviewedHours === undefined ? o : { ...o, reviewedAt: NOW - reviewedHours * H1 }]);
const T_MRS = TX.mrs.map((row) => mrRow(row));
const T_ISSUES = [...TX.issues.map((row) => tIssue(row)), ...TX.github.map((row) => tGh(row))];
const FOUND_MRS = TX.extraMrs.map((row) => mrRow(row));
const FOUND_ISSUES = TX.extraIssues.map((row) => tIssue(row));
const SEEN_AT = new Date(new Date(NOW).getFullYear(), new Date(NOW).getMonth(), new Date(NOW).getDate() - 1, 19, 10).getTime();
const okAt = NOW - 20 * 60000;
const T_SNAP = {
  version: 1, at: okAt, issues: T_ISSUES, mrs: T_MRS, remotes: { at: NOW, map: T_REMOTES, key: "" },
  sources: { jira: { at: NOW, error: null, connected: true, okAt }, gitlab: { at: NOW, error: null, connected: true, okAt },
    github: { at: NOW, error: null, connected: true, okAt } },
  seen: { at: SEEN_AT, mrs: Object.fromEntries(T_MRS.filter((m) => !m.title.startsWith("AB-2045")).map((m) => [m.id, { head: "h1", notes: 0 }])),
    issues: T_ISSUES.map((i) => i.key).filter((k) => k !== "AB-2037") },
};
export const T_SESSIONS = [
  { id: "ts1", tab: "tt1", task: "AB-2047", state: "waiting", projectId: "patrons", lastAt: 9 },
  { id: "ts2", tab: "tt2", task: "AB-2054", state: "working", projectId: "patrons", lastAt: 8 },
  { id: "ts3", tab: "tt3", task: "AB-2040", state: "done", projectId: "patrons", lastAt: 7 },
  { id: "ts4", tab: "tt4", task: "AB-2030", state: "idle", projectId: "patrons", lastAt: 6 },
  { id: "ts5", tab: "tt5", task: "#543", state: "idle", projectId: "backend", lastAt: 5 },
].map((s) => ({ ...s, program: { key: "claude", name: "Claude", icon: "icons/claude.svg" } }));
const source = (connected, error = null) => ({ connected, error });
const T_OK = { jira: source(true), gitlab: source(true), github: source(true) };
export const T_CFG = { ...CFG, trackers: { ...CFG.trackers, gitlab: { url: "https://gitlab.ashdown.dev" } } };
const TABS = [{ id: "board", label: tr("tasks.tab.board") }, ...TX.epicTabs.map(([id, label, count]) => ({ id, label, count, closable: true }))];
function findInput(query) {
  const input = InputState.new({ placeholder: tr("tasks.find.ph") });
  if (query) input.set_value(query);
  return input;
}
export function tasksModel({ snap = T_SNAP, config = T_CFG, world = null, expanded = new Set(), sources = T_OK, board: over, query = "", busy = false, tabOver = null, sessions = T_SESSIONS } = {}) {
  const o = { config, index: repoIndex(config, snap.remotes.map), sessions, now: NOW };
  const all = buildBoard(snap, { ...o, expanded: new Set(["review", "doing", "mine", "todo"]) });
  const worlds = boardWorlds(all, CFG.worlds, tr("sidebar.other"));
  const board = over === undefined ? buildBoard(snap, { ...o, world, expanded, query }) : over;
  return { lang: LANG, now: NOW, board, worlds, world, expanded, tabs: TABS, tab: "board", tabOver, state: { sources, busy, at: snap.at }, updated: snap.sources.jira?.okAt ?? null,
    busy, find: { input: findInput(query), query, focused: true } };
}
export const tasks = (tk, o) => tasksView(tasksModel(o), tk, tr, handlers());
const scene = (name, freshOptions = () => undefined, base = TASKS) => both(name, base, (tk) => ({ build: () => tasks(tk, freshOptions()) }));
scene("tasks-board");
scene("tasks-board_hover-card", undefined, { ...TASKS, hover: ["pb-tasks-card-issue:AB-2027"] });
scene("tasks-board_tab-hover", () => ({ tabOver: TX.epicTabs[0][0] }));
scene("tasks-board_world", () => ({ world: "fw" }));
scene("tasks-loading", () => ({ board: null }));
scene("tasks-none-connected", () => ({ board: null, sources: { jira: source(false), gitlab: source(false), github: source(false) } }));
scene("tasks-gitlab-not-connected", () => ({ snap: { ...T_SNAP, mrs: [] }, sources: { ...T_OK, gitlab: source(false) } }));
scene("tasks-failing", () => ({ sources: { ...T_OK, jira: source(true, "HTTP 502 Bad Gateway") } }));
scene("tasks-empty-column", () => ({ world: "os" }));
both("tasks-no-review-repos", TASKS, (tk) => ({ build: () =>
  tasksView({ ...tasksModel({ snap: { ...T_SNAP, mrs: T_SNAP.mrs.filter((x) => x.mine) } }), noRepos: true }, tk, tr, handlers()) }));
scene("tasks-expanded", () => ({ expanded: new Set(["review"]) }));
scene("tasks-first-snapshot", () => ({ snap: { ...T_SNAP, seen: { at: null, mrs: {}, issues: [] } } }));
const FOUND_SNAP = { ...T_SNAP, mrs: [...T_MRS, ...FOUND_MRS], issues: [...T_ISSUES, ...FOUND_ISSUES],
  seen: { ...T_SNAP.seen, mrs: { ...T_SNAP.seen.mrs, ...Object.fromEntries(FOUND_MRS.map((m) => [m.id, { head: m.head, notes: m.notes }])) },
    issues: [...T_SNAP.seen.issues, ...FOUND_ISSUES.map((i) => i.key)] } };
const NOTHING_SIZE = { ...TASKS, height: 120 };
scene("tasks-board_search", () => ({ snap: FOUND_SNAP, query: TX.query }));
scene("tasks-board_search-nothing", () => ({ snap: FOUND_SNAP, query: TX.missing }), NOTHING_SIZE);
scene("tasks-board_refreshing", () => ({ busy: true }));
both("tasks-board_review-marks", TASKS, (tk) => ({ about: TX.reviewSeen.about, note: TX.reviewSeen.note, build: () => tasks(tk) }));
const FINISHED = T_SESSIONS.map((s) => (s.task === "AB-2054" ? { ...s, state: "done" } : s));
both("tasks-board_finished-dot", TASKS, (tk) => ({ about: TX.finishedDot.about, note: TX.finishedDot.note, build: () => tasks(tk, { sessions: FINISHED }) }));
both("tasks-board_world-dot", TASKS, (tk) => ({ about: TX.worldDot.about, note: TX.worldDot.note, build: () => tasks(tk) }));
