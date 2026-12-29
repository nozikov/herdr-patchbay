import { div } from "gpui-kit";
import { both, text, tr, imp, modImp, menuScene, measuredScene, buildSidebar, buildStatus, sidebarHost, HOME, LANG } from "./kit.mjs";
import { S, CFG, sidebar } from "./fixtures.mjs";
import { SBN } from "./sidebar.mjs";
import { CHAT_SIZE, chatView } from "./chat.mjs";
import { user, asst } from "./chat-log.mjs";
import { setShared } from "../dom-stub.mjs";

const D = text("coordinator");
const { menuItems, placeItems } = await imp("lib/menu.js");
const { Conversation } = await modImp("patchbay-chat", "conversation.js");
const { pinnedSessions } = await imp("lib/tree.js");
const { peekModel, peekRow } = await imp("lib/peek.js");
const { startedOf, cleanSlateOffered } = await imp("lib/coordinator.js");
const { peekView, PEEK_MARGIN } = await imp("ui/peek.js");
const { PEEK_W, PEEK_GAP } = await imp("roles/peek.js");

const COORDINATOR_NAME = tr("sidebar.coordinator");
const named = ([world, project, name, ...rest]) => [world, project, name || COORDINATOR_NAME, ...rest];
const OWN_ID = (i) => `k${i + 1}`;
const withOwnGlyph = (s) => (s.coordinates == null ? s : { ...s, program: { ...s.program, coordinator: true } });
let made = null;
const sessions = () => (made ??= D.sessions.map((row, i) => withOwnGlyph({ ...S(named(row)), id: OWN_ID(i) })));
const FREE_WORLD = "sh";
const LED_WORLD = "fw";
const FOLD = { collapsedWorlds: ["os"], openedWorlds: [LED_WORLD, FREE_WORLD], openedProjects: ["backend", "front", "patrons"] };
const WORLDS_SIZE = { ...SBN, height: 384 };
const PINNED_SIZE = { ...SBN, height: 453 };
const worlds = (tk, list = sessions(), ui = {}) => sidebar(tk, "worlds", ui, FOLD, list);
const withoutCoordinatorOf = (world) => sessions().filter((s) => s.coordinates !== world);
const pinnedIn = (world) => sessions().map((s) => (s.coordinates === world ? { ...s, pinnedAt: 1 } : s));

both("sidebar-worlds_coordinator", WORLDS_SIZE, (tk) => ({ about: D.coordinator.about, note: D.coordinator.head, build: () => worlds(tk) }));
both("sidebar-worlds_coordinator-start", WORLDS_SIZE, (tk) => ({ about: D.coordinator.about, note: D.coordinator.start,
  hover: [`pb-w-${FREE_WORLD}`, `pb-lead-new-${FREE_WORLD}`],
  build: () => worlds(tk, withoutCoordinatorOf(FREE_WORLD), { over: `w:${FREE_WORLD}` }) }));
const withPinned = (list) => ({ tab: "worlds", by: "state", waiting: buildStatus(list, CFG, { t: tr }).count, pinned: pinnedSessions(list, CFG),
  worlds: buildSidebar(list, CFG, "herdr-patchbay", [], FOLD) });
both("sidebar-worlds_coordinator-pinned", PINNED_SIZE, (tk) => ({ about: D.coordinator.about, note: D.coordinator.pinned,
  build: () => sidebarHost(tk, withPinned(pinnedIn(FREE_WORLD))) }));

both("sidebar-status_coordinator", { ...SBN, height: 640 }, (tk) => ({ about: D.status.about,
  build: () => sidebar(tk, "status", {}, FOLD, sessions()) }));
both("sidebar-status_coordinator-by-project", { ...SBN, height: 640 }, (tk) => ({ note: D.status.byProject,
  build: () => sidebar(tk, "status", {}, { ...FOLD, statusView: "project" }, sessions()) }));

const led = (s) => s.coordinates === LED_WORLD;
const finished = () => sessions().map((s) => (led(s) ? { ...s, state: "done", shown: false, said: D.card.said } : s));
const LED_HEAD_TOP = 165;
const CARD_LEFT = SBN.width + PEEK_GAP - PEEK_MARGIN;
const CARD_SCENE = { width: CARD_LEFT + PEEK_W, height: 424 };
const untouched = () => null;
function sidebarWithCard(tk) {
  const list = finished();
  const coordinator = { ...list.find(led), started: startedOf(list, LED_WORLD) };
  const card = peekModel(coordinator, peekRow(coordinator, CFG, tr), tr, HOME, { lang: LANG });
  return div().relative().size_full()
    .child(div().absolute().top(0).left(0).w(SBN.width).h(CARD_SCENE.height).child(worlds(tk, list)))
    .child(div().absolute().top(LED_HEAD_TOP - PEEK_MARGIN).left(CARD_LEFT).w(PEEK_W).child(peekView(card, tk, untouched)));
}
both("sidebar-worlds_coordinator-card", { ...CARD_SCENE, bg: (tk) => tk.color.canvas }, (tk) => ({ about: D.card.about, note: D.card.note,
  hover: [`pb-lead-${OWN_ID(0)}`], build: () => sidebarWithCard(tk) }));

const SAMPLE_COORDINATOR = sessions().find((s) => s.coordinates === FREE_WORLD);
const COORDINATOR_MENU = menuItems([["pin", "markUnread", "park"], ["sessionSettings", ...placeItems(SAMPLE_COORDINATOR, [], cleanSlateOffered(SAMPLE_COORDINATOR)), "copyId"], ["finish"]]);
menuScene("sidebar-worlds_coordinator-menu", COORDINATOR_MENU, "cleanSlate", { about: D.cleanSlate.about, note: D.cleanSlate.menu });

const CONTEXT_WINDOW = 200000;
const CROWDED_USED = 156000;
const FRESH_SIZE = { ...CHAT_SIZE, height: 440 };
const ANSWERED_AFTER_SECONDS = 30;
const talk = () => [user(0, D.cleanSlate.ask), asst("k1", ANSWERED_AFTER_SECONDS, [{ type: "text", text: D.cleanSlate.answer }], "end_turn")]
  .map((record, i) => ({ off: i * 1000, kind: "line", data: JSON.stringify(record) }));
const coordinatorChat = (tk, dark) => {
  const c = chatView(tk, dark, { answered: true, status: "idle", focused: true });
  setShared("patchbay.sessions", { rows: [{ address: c.addr, name: COORDINATOR_NAME, coordinates: "fw", cleanSlate: true }] });
  c.conv = new Conversation(c.kind);
  c.conv.feed(talk());
  c.conv.meta = { ...c.conv.meta, used: CROWDED_USED, window: CONTEXT_WINDOW, mode: { key: "mode.ask", free: false } };
  return c;
};
both("chat-info_clean-slate", FRESH_SIZE, (tk, dark) => ({ about: D.cleanSlate.about, note: D.cleanSlate.chat, ...measuredScene(coordinatorChat)(tk, dark) }));
