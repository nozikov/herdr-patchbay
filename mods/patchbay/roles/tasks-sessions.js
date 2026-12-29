import { shared, setShared, props, closeOverlay } from "herdr";
import { staleBoot } from "../lib/jump.js";
import { buildSessionsBoard, sessionsWorlds, SESSIONS_TAB } from "../lib/parked.js";
import { withTrackerNews } from "../lib/parked-news.js";
import { detailTarget } from "../lib/task-detail.js";
import { t } from "../lib/i18n.js";
import { SESSIONS_BOARD, SESSION_SAID, SESSION_SAID_ASK, PARK_REQ } from "./shared.js";
import { saidShown } from "../lib/board-said.js";
import { findField } from "./tasks-window.js";

function publishedCards(start) {
  const published = shared(SESSIONS_BOARD);
  return staleBoot(published, start) || !Array.isArray(published.cards) ? [] : published.cards;
}

function askFullSaid(id) {
  if ((shared(SESSION_SAID_ASK)?.id ?? null) !== id) setShared(SESSION_SAID_ASK, id ? { id } : null);
}

function aboutOf(target, detail) {
  if (!target) return null;
  if (!detail) return { kind: "task", text: "", loading: true };
  return !detail.error && detail.body ? { kind: "task", text: detail.body } : null;
}

const fieldModel = (tw, input) => ({ input, focused: tw.focusedFields.has(input) });
const titleOf = (snap, key) => (key ? (snap?.issues ?? []).find((i) => i.key === key)?.title ?? null : null);

const targetOf = (card) => (card?.task ? detailTarget(card.task) : null);

function paneModelOf(tw, card, { lang, now }) {
  const target = targetOf(card);
  return { ...card, said: saidShown(card, shared(SESSION_SAID)), taskTitle: titleOf(tw.snap, target?.key), about: aboutOf(target, target ? tw.details.get(target.key) : null),
    saidOpen: Boolean(tw.session?.saidOpen), aboutOpen: tw.session?.aboutOpen !== false,
    notes: card.notes ?? [], note: fieldModel(tw, tw.noteField), parking: tw.parking ? fieldModel(tw, tw.parkField) : null, lang, now };
}

export const tasksSessionsMethods = {
  initTasksSessions(lang) {
    const tw = this.tw;
    Object.assign(tw, { sessionsFind: findField(tw, t(lang, "sessions.find.ph")), sessionsWorld: null, sessionsExpanded: new Set(), sessionsDays: new Set(),
      session: null, parking: false, giveBack: false, noteField: findField(tw, ""), parkField: findField(tw, "") });
    tw.noteField.on("submit", (_e, cx) => this.sessionNote(cx));
    tw.parkField.on("submit", (_e, cx) => this.sessionParkSet(cx));
  },

  tasksOnSessions() {
    return this.tw.tab === SESSIONS_TAB;
  },

  tasksFindField() {
    return this.tasksOnSessions() ? this.tw.sessionsFind : this.tw.find;
  },

  tasksFindModel() {
    const field = this.tasksFindField();
    return { input: field, query: field.value(), focused: this.tw.focusedFields.has(field) };
  },

  tasksPickWorld(id) {
    const world = id === "all" ? null : id;
    if (this.tasksOnSessions()) this.tw.sessionsWorld = world;
    else this.tw.world = world;
  },

  tasksSessionsModel(lang, now) {
    const tw = this.tw;
    const cards = withTrackerNews(publishedCards(tw.start), tw.snap);
    const worlds = sessionsWorlds(this.config, cards, (k, p) => t(lang, k, p));
    if (tw.sessionsWorld != null && !worlds.some((w) => w.id === tw.sessionsWorld)) tw.sessionsWorld = null;
    const sessions = buildSessionsBoard(cards, { world: tw.sessionsWorld, query: tw.sessionsFind.value(), expanded: tw.sessionsExpanded, now: Date.now(), days: tw.sessionsDays });
    return { sessions, sessionsExpanded: tw.sessionsExpanded, worlds, world: tw.sessionsWorld, session: this.sessionPaneModel(lang, now, cards) };
  },

  sessionPaneModel(lang, now, cards = publishedCards(this.tw.start)) {
    const tw = this.tw;
    const card = tw.session && this.tasksOnSessions() ? cards.find((x) => x.id === tw.session.id) : null;
    if (!card) {
      this.sessionPaneDrop();
      return null;
    }
    if (card.parked) this.sessionParkOff();
    return paneModelOf(tw, card, { lang, now });
  },

  sessionPaneDrop({ giveBack = true } = {}) {
    const tw = this.tw;
    const open = tw.session != null;
    if (open && giveBack && (tw.focusedFields.has(tw.noteField) || tw.focusedFields.has(tw.parkField))) tw.giveBack = true;
    Object.assign(tw, { session: null, parking: false });
    if (open) askFullSaid(null);
    return open;
  },

  sessionGiveBack() {
    if (!this.tw.giveBack) return;
    this.tw.giveBack = false;
    this.tasksFindField().focus();
  },

  sessionPaneOpen(card, cx) {
    const tw = this.tw;
    if (tw.session?.id === card.id) {
      this.sessionPaneClose(cx);
      return;
    }
    this.sessionParkOff();
    this.sessionGiveBack();
    tw.session = { id: card.id, asked: null, saidOpen: false, aboutOpen: true };
    askFullSaid(null);
    this.sessionTaskFetch(cx);
    cx.notify();
  },

  sessionFold(key, cx) {
    const pane = this.tw.session;
    if (!pane) return;
    pane[key] = !pane[key];
    if (key === "saidOpen") askFullSaid(pane.saidOpen ? pane.id : null);
    cx.notify();
  },

  sessionTaskFetch(cx) {
    const pane = this.tw.session;
    const target = pane && targetOf(publishedCards(this.tw.start).find((x) => x.id === pane.id));
    if (!target || target.key === pane.asked) return;
    pane.asked = target.key;
    this.tasksPaneFetch(target, cx);
  },

  sessionPaneClose(cx) {
    const open = this.sessionPaneDrop();
    this.sessionGiveBack();
    if (open) cx.notify();
    return open;
  },

  sessionSaidForget() {
    if (this.tw.session?.saidOpen) askFullSaid(null);
  },

  sessionParkOff() {
    const tw = this.tw;
    if (!tw.parking) return false;
    if (tw.focusedFields.has(tw.parkField)) tw.giveBack = true;
    tw.parking = false;
    return true;
  },

  sessionParkClose(cx) {
    if (!this.sessionParkOff()) return false;
    this.sessionGiveBack();
    cx.notify();
    return true;
  },

  sessionRequest(kind, extra) {
    const id = this.tw.session?.id;
    if (id) setShared(PARK_REQ, { at: Date.now(), id, kind, ...extra });
  },

  sessionNote(cx) {
    const field = this.tw.noteField;
    const text = field.value().trim();
    if (!text) return;
    this.sessionRequest("note", { text });
    field.set_value("");
    cx.notify();
  },

  sessionPark(cx) {
    const tw = this.tw;
    tw.parking = true;
    tw.parkField.set_value("");
    tw.parkField.focus();
    cx.notify();
  },

  sessionParkSet(cx) {
    if (!this.tw.parking) return;
    this.sessionRequest("park", { reason: this.tw.parkField.value().trim() });
    this.sessionParkClose(cx);
  },

  sessionResume(card) {
    if (!card?.closed || card.gone) return;
    setShared(PARK_REQ, { at: Date.now(), id: card.id, kind: "resume" });
    closeOverlay(props().overlay);
  },

  sessionsFlip(set, key, cx) {
    if (set.has(key)) set.delete(key);
    else set.add(key);
    cx.notify();
  },

  tasksSessionsHandlers() {
    const open = this.tw.sessionsExpanded;
    return {
      sessionCard: (card, cx) => this.sessionPaneOpen(card, cx),
      sessionOpen: (card) => this.pick({ id: card.id, tab: card.tab }),
      sessionResume: (card) => this.sessionResume(card),
      sessionsMore: (id, cx) => this.sessionsFlip(open, id, cx),
      sessionsDay: (key, cx) => this.sessionsFlip(this.tw.sessionsDays, key, cx),
      sessionClose: (cx) => this.sessionPaneClose(cx),
      sessionSaidFold: (cx) => this.sessionFold("saidOpen", cx),
      sessionAboutFold: (cx) => this.sessionFold("aboutOpen", cx),
      sessionUnpark: () => this.sessionRequest("unpark"),
      sessionNote: (cx) => this.sessionNote(cx),
      sessionPark: (cx) => this.sessionPark(cx),
      sessionParkSet: (cx) => this.sessionParkSet(cx),
      sessionParkCancel: (cx) => this.sessionParkClose(cx),
    };
  },
};
