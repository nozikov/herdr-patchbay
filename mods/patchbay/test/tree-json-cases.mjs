import { parseConfig } from "../lib/config.js";
import { buildSidebar, buildStatus, pinnedSessions } from "../lib/tree.js";

const config = (sidebar) => parseConfig(JSON.stringify({ version: 1, sidebar, worlds: [
  { id: "sh", name: "Ashdown", hue: 305, collapsed: true, projects: [
    { id: "shop", name: "patrons", folder: "/x", worktreeRoots: ["/wt"] },
    { id: "shop2", name: "", folder: "/x2", grouping: "always" }] },
  { id: "fw", name: "Eastley", hue: 250, projects: [{ id: "be", name: "backend", folder: "/y", grouping: "never" }] },
  { id: "empty", name: "Empty", projects: [{ id: "none", name: "none", folder: "/z" }] }] }), "/Users/a");
const CFG = config({ expandOnlyCurrent: false });
const ONLY = config({ expandOnlyCurrent: true, grouping: "always" });
const HIDE = config({ hidePreviews: true });

const S = (id, state, lastAt, over = {}) => ({ id, agent: "claude", name: `n-${id}`, task: null, worldId: "sh",
  projectId: "shop", cwd: "/x", lastAt, state, blocking: false, archived: false, children: [], question: null, ...over });
const SESSIONS = [
  S("a1", "working", 9, { task: "T1", cwd: "/wt/a1", activity: { key: "run", params: { cmd: "ls" } }, tab: "t1" }),
  S("a2", "done", 8, { task: "T1", outcome: "All **green**", dir: "/wt/a2" }),
  S("a3", "waiting", 7, { question: "Commit?", blocking: true, shown: true, tab: "t3" }),
  S("a4", "waiting", 7, { waitingFor: "permission", command: "rm -rf x", task: "T2" }),
  S("a5", "waiting", 2, { waitingFor: "subagent", pinnedAt: 0 }),
  S("a6", "seen", 6, { outcome: "Seen it", pinnedAt: Number.NaN }),
  S("a7", "idle", 6, { outcome: "| a | b |\n|---|---|\n| 1 | 2 |", pinnedAt: null }),
  S("p1", "idle", 1, { pinnedAt: 5 }),
  S("p2", "idle", 1, { pinnedAt: 0.5 }),
  S("b1", "working", 4, { projectId: "shop2", task: "T3" }),
  S("b2", "waiting", 3, { projectId: "shop2", question: "Which?", blocking: true }),
  S("c1", "idle", 2, { worldId: "fw", projectId: "be", task: "T4", outcome: "Done earlier" }),
  S("c2", "done", 3, { worldId: "fw", projectId: "be", task: "T4", outcome: "Shipped" }),
  S("o1", "idle", 2, { worldId: null, projectId: null }),
  S("o2", "sleeping", 1, { worldId: null, projectId: null }),
  S("o3", "done", 5, { worldId: "sh", projectId: "gone" }),
  S("z1", "sleeping", 1), S("z2", "lost", 1), S("x1", "waiting", 1, { archived: true }),
  S("q1", "toString", 1), S("q2", "weird", 1), S("q3", "constructor", 1),
  S("g1", "idle", 3, { bare: true, program: { name: "OpenCode" }, name: "shell" }),
  S("g2", "idle", 3, { bare: true, program: { name: "OpenCode" }, name: "OpenCode" }),
];
const SHELLS = [
  { address: "h/1", tab: "t9", spaceName: "patrons", cwd: "/x", title: "npm run dev" },
  { address: "h/2", tab: "t8", spaceName: "nowhere", cwd: "/nowhere", title: "top" },
  { address: "h/3", tab: "t7", spaceName: "backend", cwd: "/y", title: "logs" },
];
const VIEW = { collapsedWorlds: ["fw"], collapsedProjects: ["shop2", ":other"], openedWorlds: ["sh"], openedProjects: ["be"] };
const tr = (k, p) => `${k}:${JSON.stringify(p ?? null)}`;

const SIDEBAR = {
  "all, no shells, no view": () => buildSidebar(SESSIONS, CFG, null),
  "all, shells, view": () => buildSidebar(SESSIONS, CFG, "shop", SHELLS, VIEW),
  "only current, grouping always": () => buildSidebar(SESSIONS, ONLY, "be", SHELLS),
  "only current, opened": () => buildSidebar(SESSIONS, ONLY, "be", null, { openedProjects: ["shop", ":other"], openedWorlds: ["sh"] }),
  "orphan shells alone": () => buildSidebar([], CFG, null, [SHELLS[1]]),
  "nothing": () => buildSidebar([], CFG, null, [], {}),
  "folded only": () => buildSidebar([S("z", "sleeping", 1), S("y", "lost", 2, { worldId: null, projectId: null })], CFG, null),
};
const STATUS = {
  "oldest, t": () => buildStatus(SESSIONS, CFG, { t: tr }),
  "newest, t": () => buildStatus(SESSIONS, CFG, { order: "newest", t: tr }),
  "no options": () => buildStatus(SESSIONS, CFG),
  "hidden previews": () => buildStatus(SESSIONS, HIDE, { t: tr }),
  "no config": () => buildStatus(SESSIONS, undefined, { order: "other" }),
  "nothing": () => buildStatus([], CFG),
};

export function outputs() {
  const out = {};
  for (const [name, f] of Object.entries(SIDEBAR)) out[`sidebar: ${name}`] = JSON.stringify(f());
  for (const [name, f] of Object.entries(STATUS)) out[`status: ${name}`] = JSON.stringify(f());
  out.pinned = JSON.stringify(pinnedSessions(SESSIONS, CFG));
  return out;
}
