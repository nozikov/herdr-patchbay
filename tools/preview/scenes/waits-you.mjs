import { v_flex, setShared, InputState } from "../dom-stub.mjs";
import { both, text, tr, imp, modImp, ago, measuredScene, sidebarHost, buildSidebar, buildStatus, railView, railModel, handlers, LANG } from "./kit.mjs";
import { S, CFG } from "./fixtures.mjs";
import { SBN } from "./sidebar.mjs";
import { CHAT_SIZE, chatView } from "./chat.mjs";
import { user, asst } from "./chat-log.mjs";

const D = text("waits-you"), C = text("coordinator");
const { Conversation } = await modImp("patchbay-chat", "conversation.js");
const { withAsks } = await imp("lib/owner-asks-count.js");

const WORLD = "fw", OPENED = "q1", SECOND = "q2", THIRD = "q3";
const MANY = 9, SHORT = 3;
const ANSWERED_AFTER_SECONDS = 30;
const LIST = "patchbay.owner.asks", PREFS = "patchbay.chat.prefs";
const askOf = ([session, minutes, words, why, options], i) => ({ id: `q${i + 1}`, text: words, why, options, at: ago(minutes),
  session: { id: `s${session}`, name: D.session[session], address: `t${20 + session}` } });
const asks = (n) => Array.from({ length: n }, (_, i) => askOf(D.asks[i % D.asks.length], i));
const answered = (list, id, answer) => list.map((a) => (a.id === id ? { ...a, answer: { at: a.at, ...answer } } : a));
const talk = (bundle) => [user(0, D.ask), ...(bundle ? [user(1, D.bundle)] : []), asst("w1", ANSWERED_AFTER_SECONDS, [{ type: "text", text: D.answer }], "end_turn")]
  .map((record, i) => ({ off: i * 1000, kind: "line", data: JSON.stringify(record) }));

const RUSSIAN = { world: WORLD, name: tr("sidebar.coordinator"), lang: LANG };
export function coordinatorChat(tk, dark, { voice = RUSSIAN, list, folded = false, status = "idle", bundle = false, opened, own = "", seenAt = null, width = CHAT_SIZE.width }) {
  const c = chatView(tk, dark, { answered: true, status, width, lang: voice.lang });
  setShared("patchbay.sessions", { rows: [{ address: c.addr, name: voice.name, coordinates: voice.world }] });
  setShared(LIST, { worlds: { [voice.world]: list } });
  setShared(PREFS, { asksFolded: folded });
  c.conv = new Conversation(c.kind);
  c.conv.feed(voice.records ?? talk(bundle));
  c.height = CHAT_SIZE.height;
  c.initAsks();
  if (seenAt) c.askSeenAt.set(voice.world, seenAt);
  if (opened) c.askChosen.set(voice.world, opened);
  for (const a of list) c.askInputs.set(`${voice.world}/${a.id}`, InputState.new({ placeholder: c.tk.text["asks.own"], value: a.id === opened ? own : "" }));
  return c;
}
const CHATS = {
  open: { list: asks(SHORT), opened: OPENED, bundle: true },
  folded: { list: asks(SHORT), folded: true },
  fresh: { list: asks(SHORT + 1), folded: true, seenAt: ago(D.asks[SHORT - 1][1]) },
  sending: { list: answered(asks(SHORT), SECOND, { text: D.said }), opened: THIRD, own: D.own, status: "working" },
  failed: { list: answered(asks(SHORT), SECOND, { text: D.said, failed: tr("asks.failed.asking") }), opened: SECOND },
  long: { list: asks(MANY), opened: OPENED },
};
for (const [state, options] of Object.entries(CHATS)) {
  both(`waits-you_${state}`, CHAT_SIZE, (tk, dark) => ({ about: D.about, note: D[state], ...measuredScene((t, d) => coordinatorChat(t, d, options))(tk, dark) }));
}

const NARROW = 460;
const titled = (list, id, title) => list.map((a) => (a.id === id ? { ...a, text: D.titles[title] } : a));
const explained = (list, id) => list.map((a) => (a.id === id ? { ...a, why: D.longWhy } : a));
const worded = (list, id) => list.map((a) => (a.id === id ? { ...a, options: D.longOptions } : a));
const TITLES = {
  two: { list: titled(asks(SHORT), SECOND, "two"), opened: SECOND },
  four: { list: explained(titled(asks(MANY), OPENED, "four"), OPENED), opened: OPENED },
  options: { list: worded(explained(asks(SHORT), OPENED), OPENED), opened: OPENED, width: NARROW },
  narrow: { list: titled(asks(SHORT), OPENED, "two"), opened: OPENED, width: NARROW },
  after: { list: answered(titled(asks(SHORT), SECOND, "two"), SECOND, { text: D.said }), opened: SECOND, status: "working" },
};
for (const [state, options] of Object.entries(TITLES)) {
  both(`waits-you-title_${state}`, { ...CHAT_SIZE, width: options.width ?? CHAT_SIZE.width }, (tk, dark) => ({ about: D.titleAbout, note: D[state], ...measuredScene((t, d) => coordinatorChat(t, d, options))(tk, dark) }));
}

const COUNTS = { fw: asks(SHORT), sh: asks(2), os: asks(1) };
const named = ([world, project, name, state, ...rest], i) => ({ ...S([world, project, name || tr("sidebar.coordinator"), world === "os" && !project ? "idle" : state, ...rest]), id: `k${i + 1}` });
const withGlyph = (s) => (s.coordinates == null ? s : { ...s, program: { ...s.program, coordinator: true } });
const sessions = () => withAsks(C.sessions.map(named).map(withGlyph), COUNTS);
const FOLD = { collapsedWorlds: ["os"], openedWorlds: ["fw", "sh"], openedProjects: ["backend", "front", "patrons"] };
const status = () => buildStatus(sessions(), CFG, { t: tr });
const panel = (tk, tab) => sidebarHost(tk, { tab, by: "state", waiting: status().count, worlds: buildSidebar(sessions(), CFG, "herdr-patchbay", [], { ...FOLD, asks: COUNTS }), status: status() });
const RAIL = { width: 44, height: 420, bg: (tk) => tk.color.side };

both("waits-you-count_worlds", { ...SBN, height: 384 }, (tk) => ({ about: D.countAbout, note: D.worlds, build: () => panel(tk, "worlds") }));
both("waits-you-count_status", { ...SBN, height: 640 }, (tk) => ({ about: D.countAbout, note: D.status, build: () => panel(tk, "status") }));
both("waits-you-count_rail", RAIL, (tk) => ({ about: D.countAbout, note: D.rail,
  build: () => v_flex().size_full().bg(tk.color.side).children(railView(railModel(status()), tk, LANG, handlers(), true)) }));
