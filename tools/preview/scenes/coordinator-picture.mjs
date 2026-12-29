import { div, v_flex } from "../dom-stub.mjs";
import { both, text, tr, imp, modImp, LANG, HOME, NOW, cx0, ago, handlers, buildSidebar, buildStatus, sidebarHost, railView, railModel } from "./kit.mjs";
import { picturedWorlds, S } from "./fixtures.mjs";
import { tabsHost, paneHead, claude, TABS_SIZE, PANE_SIZE } from "./tabs.mjs";
import { TASKS, tasksModel } from "./tasks.mjs";

const D = text("coordinator-picture");
const { glyphOf } = await imp("lib/glyph.js");
const { tasksView } = await imp("ui/tasks.js");
const { buildSessionsBoard, sessionCards, sessionsWorlds, SESSIONS_TAB } = await imp("lib/parked.js");
const { toastStack, TOAST } = await modImp("patchbay-notices", "ui/toast.js");

const { config: CFG, coordinatorOf } = picturedWorlds(D.worlds);
const COORDINATORS = D.coordinators.map(coordinatorOf);
const LIST = [...COORDINATORS, S(D.session)];
const status = () => buildStatus(LIST, CFG, { t: tr });
const side = (tk) => tk.color.side;
const RAIL_WIDTH = 44, NOTICES_HEIGHT = 200;
const ORDER = ["working", "waiting", "done", "idle"];
const byState = (state) => COORDINATORS.find((s) => s.state === state && s.program.pic);
const PANE_WORD = { waiting: "blocked" };

both("coordinator-picture_status", { width: 288, height: 540, bg: side }, (tk) => ({ about: D.about, note: D.status,
  build: () => sidebarHost(tk, { tab: "status", by: "state", waiting: status().count, worlds: buildSidebar(LIST, CFG, null, [], {}), status: status() }) }));
both("coordinator-picture_rail", { width: RAIL_WIDTH, height: 330, bg: side }, (tk) => ({ note: D.rail,
  build: () => v_flex().size_full().bg(tk.color.side).children(railView(railModel(status()), tk, LANG, handlers(), true)) }));
const tabbed = () => ORDER.map(byState).map((s, i) => ({ ...s, coordinates: undefined, worldId: "os", projectId: "herdr-patchbay",
  cwd: `${HOME}/IdeaProjects/herdr-patchbay`, tab: `tab${i + 1}`, shown: i === 0 }));
both("coordinator-picture_tabs", TABS_SIZE, (tk, dark) => ({ note: D.tabs, build: () => tabsHost(tk, dark, { sessions: tabbed() }).render(cx0) }));
both("coordinator-picture_pane", { ...PANE_SIZE, height: ORDER.length * PANE_SIZE.height }, (tk, dark) => ({ note: D.pane,
  build: () => v_flex().size_full().children(ORDER.map((state) => div().h(PANE_SIZE.height).flex_none()
    .child(paneHead(tk, dark, { program: { ...claude, coordinator: true, pic: byState(state).program.pic }, status: PANE_WORD[state] ?? state })))) }));
const noticeOf = (s) => ({ id: s.id, kind: s.state, session: s.name, at: ago(2), glyph: glyphOf(s.program), terminal: s.id, hue: null, project: null, body: s.question ?? s.outcome });
both("coordinator-picture_notices", { width: TOAST.width, height: NOTICES_HEIGHT, bg: (tk) => tk.color.canvas }, (tk) => ({ note: D.notices,
  build: () => toastStack(["waiting", "done"].map(byState).map(noticeOf), tk, LANG, handlers()) }));
function board(tk) {
  const m = tasksModel({}), cards = sessionCards(LIST, CFG, tr), expanded = new Set(["idle"]);
  return tasksView({ ...m, tab: SESSIONS_TAB, tabs: [m.tabs[0], { id: SESSIONS_TAB, label: tr("tasks.tab.sessions") }], sessionsExpanded: expanded, session: null,
    sessions: buildSessionsBoard(cards, { query: "", expanded, now: NOW, days: new Set() }), worlds: sessionsWorlds(CFG, cards, tr) }, tk, tr, handlers());
}
both("coordinator-picture_board", { ...TASKS, height: 480 }, (tk) => ({ note: D.board, build: () => board(tk) }));
