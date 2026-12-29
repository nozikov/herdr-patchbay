import { InputState } from "../dom-stub.mjs";
import { imp, both, tr, text, LANG, NOW, ago, handlers, menuScene } from "./kit.mjs";
import { CFG, SESSIONS, VIEW, S, sidebar } from "./fixtures.mjs";
import { SBN } from "./sidebar.mjs";
import { TASKS, T_SESSIONS, tasksModel } from "./tasks.mjs";

const D = text("parked");
const { tasksView } = await imp("ui/tasks.js");
const { buildSessionsBoard, sessionCards, sessionsWorlds, SESSIONS_TAB } = await imp("lib/parked.js");
const { parkAskView, PARK_ASK_WIDTH } = await imp("ui/park-ask.js");

const parkedOf = (p) => (p ? { parked: { at: ago(p[0]), reason: p[1] } } : {});
const LIVE = SESSIONS.map((s) => {
  const o = D.over[s.name];
  return o ? { ...s, ...(o.task ? { task: o.task } : {}), ...parkedOf(o.parked) } : s;
});
const STATUS_HEIGHT = 960;
const scene = (name, base, extra, draw) => both(name, base, (tk) => ({ ...extra, build: () => draw(tk) }));

scene("sidebar-worlds_parked", SBN, { about: D.about.mark, note: D.note.worlds }, (tk) => sidebar(tk, "worlds", {}, VIEW, LIVE));
scene("sidebar-status_parked", { ...SBN, height: STATUS_HEIGHT }, { note: D.note.status }, (tk) => sidebar(tk, "status", {}, VIEW, LIVE));
const BOARD_SESSIONS = T_SESSIONS.map((s) => (s.task === D.boardTask ? { ...s, state: "idle", parked: { at: ago(2 * 24 * 60), reason: D.boardReason } } : s));
scene("tasks-board_parked", TASKS, { note: D.note.taskCard }, (tk) => tasksView(tasksModel({ sessions: BOARD_SESSIONS }), tk, tr, handlers()));

const MENU_TAIL = ["-", "rename", "move", "copyId", "-", "finish"];
menuScene("menu-session_park", ["pin", "markUnread", "park", ...MENU_TAIL], "park", { about: D.about.menu, note: D.note.set });
menuScene("menu-session_unpark", ["pin", "markUnread", "unpark", ...MENU_TAIL], "unpark", { note: D.note.lift });
function askModel() {
  const s = LIVE.find((x) => x.name === D.ask.name);
  const reason = InputState.new({ placeholder: "" });
  reason.set_value(D.ask.typed);
  return { name: s.name, state: s.state, program: s.program, inputs: { reason }, focus: "reason" };
}
scene("park-ask", { width: PARK_ASK_WIDTH }, { note: D.note.ask }, (tk) => parkAskView(askModel(), tk, LANG, handlers()));

const SESSIONS_TAB_ITEM = { id: SESSIONS_TAB, label: tr("tasks.tab.sessions") };
const CLOSED_LIVE = D.closed.map((c) => S([c.world, c.project, c.name, "idle", c.parked[0], { task: c.task ?? null, ...parkedOf(c.parked) }]));
const CLOSED_CARDS = sessionCards(CLOSED_LIVE, CFG, tr).map((card, i) => ({ ...card, closed: true, tab: null, gone: Boolean(D.closed[i].gone) }));
function boardModel({ query = "", expanded = new Set(), pane = null, closed = false, news = {}, extra = [], days = new Set() } = {}) {
  const m = tasksModel({ query });
  const [board, ...epics] = m.tabs;
  const live = [...LIVE, ...extra.map((row) => S(row))].map((x) => (news[x.name] ? { ...x, news: news[x.name] } : x));
  const cards = [...sessionCards(live, CFG, tr), ...(closed ? CLOSED_CARDS : [])];
  const sessions = buildSessionsBoard(cards, { query, expanded, now: NOW, days });
  const input = InputState.new({ placeholder: tr("sessions.find.ph") });
  if (query) input.set_value(query);
  return { ...m, find: { ...m.find, input, focused: m.find.focused && !pane?.parking }, tab: SESSIONS_TAB, tabs: [board, SESSIONS_TAB_ITEM, ...epics], sessions, sessionsExpanded: expanded,
    worlds: sessionsWorlds(CFG, cards, tr), session: pane ? paneModel(sessions, pane) : null };
}
function paneModel(sessions, p) {
  const card = sessions.columns.flatMap((col) => col.cards).find((x) => x.name === p.name);
  const s = [...LIVE, ...CLOSED_LIVE].find((x) => x.id === card.id);
  return { ...card, task: p.task ?? card.task, taskTitle: p.taskTitle ?? null, branch: p.branch ?? s.branch ?? null,
    about: p.about ? { kind: "task", text: p.about } : null, said: p.said, saidOpen: Boolean(p.saidOpen), aboutOpen: p.aboutOpen !== false,
    notes: p.notes.map(([min, words]) => ({ at: ago(min), text: words })),
    note: { input: InputState.new({ placeholder: "" }), focused: false }, parking: p.parking ? parkingOf(p.parking) : null, lang: LANG, now: NOW };
}
function parkingOf(typed) {
  const input = InputState.new({ placeholder: "" });
  input.set_value(typed);
  return { input, focused: true };
}
const board = (name, extra, o) => scene(name, TASKS, extra, (tk) => tasksView(boardModel(o?.()), tk, tr, handlers()));
board("tasks-sessions", { about: D.about.board, note: D.note.board });
board("tasks-sessions_search", { note: D.note.search }, () => ({ query: D.query }));
board("tasks-sessions_asleep", { note: D.note.asleep }, () => ({ expanded: new Set(["idle"]) }));
board("tasks-sessions_pane", { about: D.about.pane, note: D.note.paneTask }, () => ({ pane: D.pane.withTask }));
board("tasks-sessions_pane-no-task", { note: D.note.paneNoTask }, () => ({ pane: D.pane.noTask }));
board("tasks-sessions_pane-waiting", { note: D.note.paneMine }, () => ({ pane: D.pane.mine }));
board("tasks-sessions_pane-blocking", { note: D.note.paneBlocking }, () => ({ pane: { ...D.pane.mine, parking: D.pane.mine.typed } }));
board("tasks-sessions_closed", { about: D.about.closed, note: D.note.closedBoard }, () => ({ closed: true }));
board("tasks-sessions_pane-closed", { note: D.note.closedPane }, () => ({ closed: true, pane: D.pane.closed }));
board("tasks-sessions_pane-gone", { note: D.note.closedPaneGone }, () => ({ closed: true, pane: D.pane.gone }));
board("tasks-sessions_pane-said-open", { note: D.note.saidOpen }, () => ({ pane: { ...D.pane.withTask, said: D.saidLong, saidOpen: true } }));
board("tasks-sessions_pane-about-folded", { note: D.note.aboutFolded }, () => ({ pane: { ...D.pane.withTask, aboutOpen: false } }));
board("tasks-sessions_news", { note: D.note.flow }, () => ({ news: D.news, extra: D.older }));
board("tasks-sessions_days", { note: D.note.flowOpen }, () => ({ news: D.news, extra: D.older, days: new Set(D.openDays) }));
