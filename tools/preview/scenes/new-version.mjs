import { both, text, tr, ago, buildStatus, sidebarHost, menuScene, modImp, imp, handlers, LANG, measuredScene } from "./kit.mjs";
import { picturedWorlds, S } from "./fixtures.mjs";
import { chatView, CHAT_SIZE } from "./chat.mjs";
import { user, asst } from "./chat-log.mjs";
import { div, setShared } from "../dom-stub.mjs";

const D = text("new-version"), LEAD = text("status-lead");
const { worldFilter } = await imp("lib/world-filter.js");
const { splitLead, leadRow } = await imp("lib/lead.js");
const { Conversation } = await modImp("patchbay-chat", "conversation.js");
const { toastStack } = await modImp("patchbay-notices", "ui/toast.js");

const FROM = "2.1.356", TO = "2.1.358", LED = "fw", UPDATE = { from: FROM, to: TO, says: tr("update.chat.new", { from: FROM, to: TO }), act: tr("update.chat.now") };
const HOLD_MS = 180000, ANSWER_AFTER_SECONDS = 30;
const { config: CFG, coordinatorOf } = picturedWorlds(LEAD.worlds);
const WORK = LEAD.sessions.map((row) => S(row));
const SIDE = { width: 288, height: 270, bg: (tk) => tk.color.side };
const about = D.about;

function movingLead(failed, asks = false) {
  const lead = { ...coordinatorOf(LEAD.states.read), state: "idle", tab: null, asleep: { at: ago(1), update: { to: TO, failed, asks } } };
  const { sessions, world } = worldFilter([lead, ...WORK], CFG, LED), { session, rest } = splitLead(sessions, LED);
  return { tab: "status", by: "state", waiting: world.waiting, world, lead: { kind: "row", worldId: LED, ...leadRow(session, CFG, { t: tr }) }, worlds: [], status: buildStatus(rest, CFG, { t: tr }) };
}
for (const [name, failed, asks] of [["moving", false], ["failed", true], ["asks", false, true]]) {
  both(`new-version_lead-${name}`, SIDE, (tk) => ({ about, note: D.note[name], build: () => sidebarHost(tk, movingLead(failed, asks)) }));
}

const FIRST = ["pin", "markUnread", "park", "-", "sessionSettings", "cleanSlate"], LAST = ["copyId", "-", "finish"];
menuScene("new-version_menu", [...FIRST, "updateNow", ...LAST], "updateNow", { about, note: D.note.menu }, { update: UPDATE });
menuScene("new-version_menu-failed", ["updateRetry", ...FIRST, ...LAST], "updateRetry", { about, note: D.note.menuFailed });

const talk = () => [user(0, D.ask), asst("k1", ANSWER_AFTER_SECONDS, [{ type: "text", text: D.answer }], "end_turn")]
  .map((record, i) => ({ off: i * 1000, kind: "line", data: JSON.stringify(record) }));
const CHAT = { ...CHAT_SIZE, width: 760, height: 330 };

function leadChat(tk, dark, more = {}) {
  const c = chatView(tk, dark, { answered: true, status: "idle", focused: true, title: D.name, ...more });
  c.width = CHAT.width;
  c.conv = new Conversation(c.kind);
  c.conv.feed(talk());
  c.conv.meta = { ...c.conv.meta, used: 62000, window: 200000, mode: { key: "mode.ask", free: false } };
  return c;
}
both("new-version_chat", CHAT, (tk, dark) => ({ about, note: D.note.chat, ...measuredScene((t, d) => {
  const c = leadChat(t, d);
  setShared("patchbay.sessions", { rows: [{ address: c.addr, id: "lead", name: D.name, coordinates: LED, update: UPDATE }] });
  return c;
})(tk, dark) }));
for (const [name, asks] of [["moving", false], ["asks", true]]) {both(`new-version_chat-${name}`, CHAT, (tk, dark) => ({ about, note: asks ? D.note.chatAsks : D.note.chatMoving, ...measuredScene((t, d) => {
  const c = leadChat(t, d, { queue: [{ id: "q1", text: D.queued, files: [] }] });
  c.slateLine = c.addr;
  setShared("patchbay.sessions", { rows: [{ address: c.addr, id: "lead", name: D.name, coordinates: LED }] });
  setShared("patchbay.slates", [{ id: "lead", address: c.addr, at: Date.now(), until: Date.now() + HOLD_MS, phase: "update", to: TO, asks, says: tr(asks ? "update.chat.asks" : "update.chat.going", { to: TO }) }]);
  return c;
})(tk, dark) }));}

const notice = (n) => ({ at: ago(1), glyph: null, terminal: null, hue: null, project: null, ...n });
const toasts = (name, height, list) => both(`new-version_${name}`, { width: 412, height, bg: (tk) => tk.color.canvas },
  (tk) => ({ about, note: D.note[name], build: () => div().p(16).child(toastStack(list.map(notice), tk, LANG, handlers())) }));
toasts("notice-failed", 130, [{ id: "f", kind: "error", title: tr("update.failed.coordinator", { world: "Eastley" }), body: tr("update.failed.body"), action: { name: "patchbay.update-retry", args: {} } }]);
toasts("notice-asks", 110, [{ id: "a", kind: "error", title: tr("update.asks.coordinator", { world: "Eastley" }), body: tr("update.asks.body") }]);
toasts("notice-refused", 270, ["working", "typed", "commands"].map((why) => (
  { id: why, kind: "warning", title: tr(why === "working" ? "update.no.working.coordinator" : `update.no.${why}`), body: tr(`update.no.${why}.body`) })));
