import "./stubs/hooks.mjs";
import { state, reset } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";
import { parseConfig } from "../lib/config.js";
import { buildSidebar, buildStatus } from "../lib/tree.js";
import { worldFilter } from "../lib/world-filter.js";
import { t } from "../lib/i18n.js";

const { sidebarView } = await import("../ui/sidebar.js");
export const tk = tokens(true);
export const c = tk.color;
export const LANG = "ru";
export const tr = (k, p) => t(LANG, k, p);
export const cx = { stop_propagation() {}, notify() {} };
export const has = (...call) => state.calls.some((x) => x.length === call.length && x.every((v, i) => v === call[i]));

export const CFG = parseConfig(JSON.stringify({ version: 1, sidebar: { expandOnlyCurrent: false }, worlds: [
  { id: "sh", name: "Ashdown", hue: 305, projects: [{ id: "shop", name: "patrons", folder: "/x" }] },
  { id: "fw", name: "Eastley", hue: 250, projects: [{ id: "be", name: "backend", folder: "/y" }] }] }), "/Users/a");
export const S = (id, sessionState, lastAt, over = {}) => ({ id, agent: "claude", name: `n-${id}`, task: null, worldId: "sh", projectId: "shop",
  cwd: "/x", branch: null, lastAt, state: sessionState, blocking: false, archived: false, children: [], question: null, shown: false, tab: `t${id}`, ...over });
export const SESSIONS = [
  S("w", "waiting", 1, { question: "Commit?" }), S("r", "working", 2), S("d", "done", 3, { outcome: "All green" }),
  S("i", "idle", 4, { worldId: "fw", projectId: "be", task: "HAT-1", branch: "feat/x" }), S("z", "sleeping", 5)];

export const model = (tab, sessions = SESSIONS, opened = new Set()) => {
  const status = buildStatus(sessions, CFG, { t: tr, opened });
  return { tab, world: worldFilter(sessions, CFG, null).world, waiting: status.count, worlds: buildSidebar(sessions, CFG, null),
    status: tab === "status" ? status : undefined };
};
export const UI = { now: 10, hoveredProject: null, hovered: null, editing: null, project: "shop" };
export const handlers = (log = []) => new Proxy({}, { get: (_t, k) => (...a) => { log.push([k, ...a.filter((x) => x !== cx)]); } });
export const draw = (m, ui = {}, h = handlers()) => { reset(); return sidebarView(m, { ...UI, ...ui }, tk, LANG, h); };
