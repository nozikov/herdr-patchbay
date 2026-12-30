import { both, text, tr, imp, LANG, ago, handlers, buildStatus, buildSidebar, sidebarHost, sessionMenuView, MENU, menuHeight, tokens } from "./kit.mjs";
import { picturedWorlds, S } from "./fixtures.mjs";
import { newModel } from "./popups.mjs";

const D = text("session-priority");
const { worldFilter, ALL_WORLDS } = await imp("lib/world-filter.js");
const { queueView, queuePeek, queueMenu } = await imp("lib/queue-view.js");
const { menuItems, levelRows, rowsHeight } = await imp("lib/menu.js");
const { levelMenuView } = await imp("ui/menu.js");
const { peekView } = await imp("ui/peek.js");
const { PEEK_W } = await imp("roles/peek.js");
const { newSessionView } = await imp("ui/new-session.js");

const ONE = "fw", GLYPH = "icons/claude.svg";
const SIDE = { width: 288, height: 600, bg: (tk) => tk.color.side }, NARROW = { ...SIDE, width: 200 };
const { config: CFG } = picturedWorlds(D.worlds);
const SESSIONS = [...D.sessions, ...D.busyElsewhere].map((row) => S(row));
const BUSY = SESSIONS.filter((s) => s.state === "working");
const rowOf = ([world, name, priority, min, over], i) => ({ id: `${world}${i}`, kind: "start", name, projectId: `p-${world}`, priority, at: ago(min), task: null, brief: D.brief, ...over });
const line = (rows) => ({ rows: rows.map(rowOf), room: "full" });
const shared = (one, other = null) => ({ worlds: { [ONE]: line(one), ...(other ? { sh: line(other) } : {}) } });
const LONG_WAIT = shared(D.many), USUAL_LINE = shared(D.queued);

function modelOf(queue, { sessions = BUSY, picked = ONE, by = "state", tab = "status" } = {}) {
  const { sessions: chosen, world } = worldFilter(sessions, CFG, picked);
  const shown = queueView(queue, CFG, { picked, t: tr });
  return { tab, by, waiting: world.waiting, world, status: buildStatus(chosen, CFG, { t: tr, by }), queue: { ...shown, starts: shown.starts.map((row) => ({ ...row, glyph: GLYPH })) },
    worlds: tab === "worlds" ? buildSidebar(sessions, CFG, null, [], { openedWorlds: [ONE], openedProjects: [`p-${ONE}`] }) : [] };
}
const scene = (name, size, build) => both(`session-priority_${name}`, size, (tk) => ({ about: D.about, note: D.note[name], build: () => build(tk) }));
const panel = (name, size, queue, options, ui = {}) => scene(name, size, (tk) => sidebarHost(tk, modelOf(queue, options), { width: size.width, ...ui }));

panel("status", SIDE, null, { sessions: SESSIONS });
panel("worlds", SIDE, USUAL_LINE, { sessions: SESSIONS.filter((s) => s.worldId === ONE), tab: "worlds" });
panel("queue", SIDE, USUAL_LINE);
panel("pointer", SIDE, USUAL_LINE, {}, { over: `q:${ONE}2` });
panel("many", SIDE, LONG_WAIT);
panel("allWorlds", { ...SIDE, height: 900 }, shared(D.queued.slice(0, 4), D.elsewhere), { picked: ALL_WORLDS });
panel("narrow", NARROW, USUAL_LINE);
panel("failed", SIDE, shared(D.failed));
panel("by-project", SIDE, USUAL_LINE, { sessions: SESSIONS, by: "project" });

const ROW = tokens(false).size.row;
const SESSION_ITEMS = ["pin", "markUnread", "priority", "park", "sleep", "-", "sessionSettings", "rename", "move", "copyId", "-", "finish"];
const QUEUE_ITEMS = menuItems(queueMenu({ kind: "start" }));
const menu = (name, items, at) => scene(name, { width: MENU.width, height: menuHeight(items, ROW) }, (tk) => sessionMenuView({ handle: null, items, at, level: "high" }, tk, LANG, handlers()));
menu("menu", SESSION_ITEMS, "priority");
menu("queueMenu", QUEUE_ITEMS, "startNow");
const LEVEL_ROWS = levelRows("high");
scene("levels", { width: MENU.width, height: rowsHeight(LEVEL_ROWS, ROW) }, (tk) => levelMenuView(LEVEL_ROWS, { handle: null, at: 0 }, tk, LANG, handlers()));

const NEW = { projectId: "patrons", advanced: true, where: "worktree" };
const newScene = (name, options) => scene(name, { width: newModel().width }, (tk) => newSessionView(newModel({ ...NEW, ...options }), tk, LANG, handlers()));
newScene("new", { inputs: { name: D.task.name, branch: D.task.branch, task: D.task.key, first: D.task.first }, priority: { level: "high", task: D.task.key } });
newScene("newOpen", { inputs: { name: D.task.name }, priority: { level: "medium", task: null }, list: "level" });

const LISTED = queueView(USUAL_LINE, CFG, { picked: ONE, t: tr }).lists[0].all;
scene("card", { width: PEEK_W, height: 215, bg: (tk) => tk.color.canvas }, (tk) => peekView(queuePeek(LISTED[2], LISTED, GLYPH, tr), tk, () => {}));
