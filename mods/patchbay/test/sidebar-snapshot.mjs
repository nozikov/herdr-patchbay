import { pathToFileURL } from "node:url";
import { state, reset, InputState } from "./stubs/ui.mjs";
import { handlers, plain, callAll } from "./calls-kit.mjs";
import { tokens } from "../lib/tokens.js";
import { parseConfig } from "../lib/config.js";
import { buildSidebar, buildStatus, pinnedSessions } from "../lib/tree.js";
import { worldFilter } from "../lib/world-filter.js";
import { t } from "../lib/i18n.js";

const { sidebarView } = await import("../ui/sidebar.js");
const tk = tokens(true);
const LANG = "ru";
const tr = (k, p) => t(LANG, k, p);
const CFG = parseConfig(JSON.stringify({ version: 1, sidebar: { expandOnlyCurrent: false }, worlds: [
  { id: "sh", name: "Ashdown", hue: 305, projects: [{ id: "shop", name: "patrons", folder: "/x", worktreeRoots: ["/wt"] }, { id: "shop2", name: "second", folder: "/x2", worktreeRoots: ["/wt"] }] },
  { id: "fw", name: "Eastley", hue: 250, projects: [{ id: "be", name: "backend", folder: "/y" }] }] }), "/Users/a");
const S = (id, st, lastAt, over = {}) => ({ id, agent: "claude", name: `n-${id}`, task: null, worldId: "sh", projectId: "shop",
  cwd: "/x", branch: null, lastAt, state: st, blocking: false, archived: false, children: [], question: null, shown: false, tab: `t${id}`, ...over });
const kid = (i) => ({ id: `k${i}`, name: `child ${i}`, state: i % 3 ? "working" : "done", kind: i % 2 ? "terminal" : "task", what: i % 2 ? "npm" : undefined, beside: i === 4 });
const SHELLS = [{ address: "h/1", tab: "t9", space: "s1", spaceName: "patrons", cwd: "/x", title: "npm run dev", shown: false }];
const SESSIONS = [
  S("p1", "idle", 1, { pinnedAt: 5 }), S("p2", "waiting", 2, { pinnedAt: 6, worldId: null, projectId: null, question: "Pinned?" }),
  S("a1", "working", 9, { task: "HAT-1", cwd: "/wt/a1", activity: { key: "run", params: { cmd: "ls" } } }), S("a2", "done", 8, { task: "HAT-1", outcome: "All **green**" }),
  S("a3", "waiting", 7, { question: "Commit?", blocking: true, shown: true }), S("kids", "working", 6, { children: Array.from({ length: 10 }, (_, i) => kid(i)) }),
  S("b1", "working", 4, { projectId: "shop2", cwd: "/wt/b1" }), S("b2", "waiting", 3, { projectId: "shop2", cwd: "/wt/b2", question: "Which?" }),
  S("c1", "idle", 2, { worldId: "fw", projectId: "be", outcome: "Done earlier" }), S("c2", "done", 3, { worldId: "fw", projectId: "be", outcome: "Shipped" }),
  S("o1", "idle", 2, { worldId: null, projectId: null }), S("o2", "sleeping", 1, { worldId: null, projectId: null }),
  S("z1", "sleeping", 1), S("z2", "lost", 1)];
const STATUS_SESSIONS = [
  S("w1", "waiting", 1, { question: "Commit?" }), S("w2", "waiting", 2, { waitingFor: "permission", command: "rm -rf build", blocking: true }),
  S("w3", "waiting", 3, { waitingFor: "permission", blocking: true }), S("w4", "waiting", 4, { waitingFor: "subagent" }),
  S("r1", "working", 5, { activity: { key: "run", params: { cmd: "ls" } } }), S("r2", "working", 6),
  S("d1", "done", 7, { outcome: "All green" }), S("d2", "done", 8, { projectId: "be", worldId: "fw" }),
  S("i1", "idle", 9, { outcome: "Last word" }), S("i2", "idle", 10), S("s1", "seen", 11, { outcome: "Seen", question: "Why?" }), S("z", "sleeping", 12)];

const MODEL = (tab, sessions = SESSIONS, view = {}) => {
  const status = buildStatus(sessions, CFG, { t: tr });
  return { world: worldFilter(sessions, CFG, null).world, tab, waiting: status.count, worlds: buildSidebar(sessions, CFG, null, SHELLS, view), pinned: pinnedSessions(sessions, CFG), status: tab === "status" ? status : undefined };
};
const ed = (kind, id) => ({ kind, id, state: InputState.new({ value: "renamed" }) });
const KIDS = { openChildren: ["kids"] };
const VIEW = { collapsedWorlds: ["fw"], collapsedProjects: ["shop2"] };
const SCENES = {
  "worlds-full": [MODEL("worlds", SESSIONS, VIEW), KIDS], "worlds-open": [MODEL("worlds"), KIDS],
  "status-full": [MODEL("status", STATUS_SESSIONS), { hovered: "d1" }], "status-over": [MODEL("status", STATUS_SESSIONS), { hovered: "d2", over: "s:d2" }],
  "rename-world": [MODEL("worlds"), { editing: ed("world", "sh") }], "rename-project": [MODEL("worlds"), { editing: ed("project", "shop") }],
  "rename-session": [MODEL("worlds"), { editing: ed("session", "a3") }], "rename-status": [MODEL("status", STATUS_SESSIONS), { editing: ed("session", "w1") }],
  "drag-before": [MODEL("worlds"), { drag: { kind: "world", id: "sh", over: { kind: "world", id: "fw", where: "before" } } }],
  "drag-after": [MODEL("worlds"), { drag: { kind: "world", id: "sh", over: { kind: "world", id: "fw", where: "after" } } }],
  "drag-into": [MODEL("worlds"), { drag: { kind: "project", id: "be", over: { kind: "world", id: "sh", where: "into" } } }],
  "drag-project": [MODEL("worlds"), { drag: { kind: "project", id: "shop", over: { kind: "project", id: "shop2", where: "after" } } }],
  "drag-self": [MODEL("worlds"), { drag: { kind: "world", id: "sh", over: null } }],
  "over-world": [MODEL("worlds"), { over: "w:sh" }], "over-project": [MODEL("worlds"), { hoveredProject: "sh-shop" }],
  "over-session": [MODEL("worlds"), { over: "s:a3" }], "over-pinned": [MODEL("worlds"), { over: "s:p1" }],
  "over-child": [MODEL("worlds"), { ...KIDS, over: "c:kids:k1" }], "over-task": [MODEL("worlds"), { ...KIDS, over: "c:kids:k2" }],
  "over-shell": [MODEL("worlds"), { over: "sh:h/1" }],
  "empty-worlds": [{ tab: "worlds", waiting: 0, worlds: [], pinned: [] }, {}], "empty-status": [{ tab: "status", waiting: 0, worlds: [], status: { count: 0, groups: [], sleeping: 0 } }, {}],
  "status-sleeping-only": [{ tab: "status", waiting: 0, worlds: [], status: { count: 0, groups: [], sleeping: 3 } }, {}],
};
const UI = { now: 10, hoveredProject: null, hovered: null, editing: null, project: "shop" };

export function snapshot() {
  const out = {};
  for (const [name, [model, over]] of Object.entries(SCENES)) {
    reset();
    const log = [];
    const rows = sidebarView(model, { ...UI, ...over }, tk, LANG, handlers(log));
    out[name] = { rows: rows.length, calls: JSON.stringify(state.calls.map((c) => c.map(plain))), ids: state.ids, texts: state.texts, svgs: state.svgs, handlers: callAll(log) };
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.stdout.write(`${JSON.stringify(snapshot(), null, 1)}\n`);
