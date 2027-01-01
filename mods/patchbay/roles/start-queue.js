import { shared, setShared, notify } from "herdr";
import { spaces } from "./now.js";
import { PHASES, changeItem, claimsOf, dropItem, effectiveLevel, isListed, isRaised, itemOf, isInFlight, nextToStart, parseQueue, serializeQueue, spoiledIn, waitingIn } from "../lib/start-queue.js";
import { returnedNews } from "../lib/queue-texts.js";
import { isLevel } from "../lib/priority.js";
import { oneLine } from "../lib/state-lines.js";
import { t } from "../lib/i18n.js";
import { keepSpoiledQueue, readStartQueue, writeStartQueue } from "../io.js";
import { answersAhead, answersInLine, isLive, sessionCard, takenPlaces } from "./answer-wake.js";
import { leadNow } from "./report-lead.js";
import { saveInTurn } from "./save-in-turn.js";
import { ACT_LATE_MS, postAct } from "./session-acts.js";
import { canTell, isHeldForWork, isRunner, keepLease, letLeaseGo, mayRun, runnerIsGone, takeLease } from "./queue-lease.js";
import { START_QUEUE, QUEUE_ACTS } from "./shared.js";

const LOAD_WAIT_MS = 1000;
const ACTS_KEPT = 20;
const BRIEF_SHOWN = 400;
const ANSWER_ROW = "answer:";
const WORLD_GONE_MS = 600000;

export const nextAskedAt = (view) => Math.max(Date.now(), ...view.queue.items.map((item) => item.at + 1));
export const isRunning = (view, id) => (view.queueRuns.get(id) ?? 0) > Date.now();
export const allTabs = () => spaces().flatMap((space) => space.tabs ?? []);

export function postQueueAct(kind, id, more = {}) {
  const acts = Array.isArray(shared(QUEUE_ACTS)) ? shared(QUEUE_ACTS) : [];
  setShared(QUEUE_ACTS, [...acts.slice(1 - ACTS_KEPT), { at: Math.max(Date.now(), (acts.at(-1)?.at ?? 0) + 1), kind, id, ...more }]);
}

const roomIn = (view, cards) => (worldId) => view.config.sessionStarts.limit - takenPlaces(view, cards, worldId).length - answersAhead(view, cards, worldId);

export function startsNow(view, doc, cards) {
  const isSettled = canTell(view);
  return nextToStart(doc, { roomIn: roomIn(view, cards), isOn: view.config.sessionStarts.on, now: Date.now(),
  isFreeOfRoom: (item) => item.kind === "wake" && isLive(sessionCard(cards, item.session)) }).filter((item) => (isSettled || item.force) && !isRunning(view, item.id));
}

function rowOf(item, now) {
  const brief = item.kind === "wake" ? item.text : item.args.brief;
  return { id: item.id, kind: item.kind, name: item.name, projectId: item.projectId, priority: item.priority, at: item.at, from: item.parent.name ?? null, agent: item.args.agent ?? null, task: item.args.task ?? null, brief: oneLine(brief, BRIEF_SHOWN),
    ...(isRaised(item, now) ? { raised: effectiveLevel(item, now) } : {}), ...(item.phase === PHASES.failed ? { failed: item.reason } : {}) };
}

function answerRow({ to, noRoomSince }, cards) {
  const card = sessionCard(cards, to);
  return { id: `${ANSWER_ROW}${to.id}`, kind: "answer", name: card?.name ?? to.name, projectId: card?.projectId ?? null, priority: card?.priority ?? "medium", at: noRoomSince, task: null, brief: null };
}

function roomWords(view, cards, worldId) {
  if (!view.config.sessionStarts.on) return "off";
  return takenPlaces(view, cards, worldId).length >= view.config.sessionStarts.limit ? "full" : null;
}

function worldQueue(view, worldId, cards, now) {
  const failed = view.queue.items.filter((item) => item.worldId === worldId && item.phase === PHASES.failed);
  const rows = [...answersInLine(view, worldId).map((entry) => answerRow(entry, cards)), ...[...waitingIn(view.queue, worldId, now), ...failed].map((item) => rowOf(item, now))];
  return rows.length ? { rows, room: roomWords(view, cards, worldId) } : null;
}

const forAnswer = (view, id) => view.reportsWaiting.filter((entry) => entry.ask && entry.to && `${ANSWER_ROW}${entry.to.id}` === id);

const ACTS = new Map([
  ["now", (_item) => ({ phase: PHASES.waiting, force: true, reason: null, news: null })],
  ["remove", (item) => ({ phase: PHASES.returned, since: Date.now(), news: returnedNews(item) })],
  ["priority", (_item, { level }) => (isLevel(level) ? { priority: level } : {})],
]);

const isQueueAwake = (view) => !view.queueShownOnce || view.queueShownRows || view.queue.items.length > 0 || view.reportsWaiting.length > 0;

function dropGoneWorlds(view, cx) {
  const known = new Set(view.config.worlds.map((world) => world.id)), gone = known.size ? view.queue.items.filter((item) => !known.has(item.worldId) && !isInFlight(item)) : [];
  if (!gone.length) { view.queueGoneAt = null; return; }
  view.queueGoneAt ??= Date.now();
  if (Date.now() - view.queueGoneAt < WORLD_GONE_MS) return;
  view.queueGoneAt = null;
  const ids = new Set(gone.map((item) => item.id)), isKept = (item) => !ids.has(item.id);
  cx.spawn(() => view.editQueue((doc) => ({ ...doc, items: doc.items.filter(isKept) })));
}

function tellSpoiled(view, copy) {
  const lang = view.config?.language;
  notify({ title: t(lang, "queue.spoiled"), body: t(lang, "queue.spoiled.body", { path: copy }), level: "warning" });
}

function followSafely(view, item, cards, cx) {
  try { view.followQueued(item, cards, cx); } catch (error) {
    console.log(`patchbay: the queue could not follow "${item.name}": ${error?.message ?? error}`);
  }
}

export const startQueueMethods = {
  initQueue() {
    this.queue = null;
    this.queueRuns = new Map();
    this.queueSeen = new Set();
    this.queueNewsTold = new Map();
    this.queueSilent = new Map();
    this.queueStart = Date.now();
    this.queueActsAt = this.queueStart - ACT_LATE_MS;
    this.queueToken = `${this.queueStart}-${Math.random()}`;
    this.queueShownOnce = false;
    this.queueShownRows = false;
  },

  async loadQueue() {
    if (this.queue) return;
    let raw;
    try { raw = await readStartQueue((copy) => tellSpoiled(this, copy)); } catch { return; }
    if (this.queue) return;
    this.queue = parseQueue(raw);
    const isFirst = !this.queueLoaded;
    this.queueLoaded = true;
    if (isFirst && this.queue.items.length) takeLease(this);
    if (spoiledIn(raw, this.queue) > 0) tellSpoiled(this, await keepSpoiledQueue(raw));
  },

  async takeQueueOver() {
    if (isRunner(this) || !mayRun(this)) return;
    const isCutOff = isHeldForWork();
    takeLease(this);
    this.queue = null;
    if (isCutOff) this.queueSlowAt = Date.now();
    leadNow(this);
    this.queueSeen.clear();
    await this.loadQueue();
    if (!this.queue?.items.length) letLeaseGo(this);
  },

  async queueInTime(cx) {
    if (!this.queue) await Promise.race([this.loadQueue(), cx.sleep(LOAD_WAIT_MS)]);
    if (this.queue) await this.takeQueueOver();
    return Boolean(this.queue) && isRunner(this);
  },

  async editQueue(change) {
    if (!this.queue || !isRunner(this)) return false;
    const was = this.queue, next = change(was);
    if (next === was) return true;
    keepLease(this);
    this.queue = next;
    const saved = await saveInTurn(this, "queue", () => writeStartQueue(serializeQueue(this.queue)));
    if (!saved && this.queue === next) this.queue = was;
    if (!this.queue.items.length) letLeaseGo(this);
    return saved && isRunner(this);
  },

  setQueueItem(id, change) {
    return this.editQueue((doc) => changeItem(doc, id, change));
  },

  dropQueueItem(id) {
    return this.editQueue((doc) => dropItem(doc, id));
  },

  queueClaims() {
    return claimsOf(this.queue).concat((this.queue?.items ?? []).filter((item) => item.kind === "start" && item.phase === PHASES.waiting && isRunning(this, item.id))
      .map((item) => ({ worldId: item.worldId, name: item.name, tab: null, at: Date.now() })));
  },

  takeQueueActs(cx) {
    const acts = (Array.isArray(shared(QUEUE_ACTS)) ? shared(QUEUE_ACTS) : []).filter((act) => act.at > this.queueActsAt);
    for (const act of acts) {
      this.queueActsAt = act.at;
      if (act.kind === "now") for (const entry of forAnswer(this, act.id)) entry.granted = true;
      const item = itemOf(this.queue, act.id);
      if (!item || !isListed(item) || isRunning(this, act.id) || !ACTS.has(act.kind)) continue;
      if (act.kind === "priority" && item.kind === "wake") postAct("priority", item.session.id, { level: act.level });
      cx.spawn(async (cx) => { await this.setQueueItem(act.id, ACTS.get(act.kind)(item, act)); this.reportsTick(cx); });
    }
  },

  queueActsTick(cx) {
    if (this.queueShownRows && (shared(QUEUE_ACTS)?.at(-1)?.at ?? 0) > this.queueActsAt) this.reportsTick(cx);
  },

  queueTick(cards, cx) {
    if (!this.queue) { cx.spawn(() => this.loadQueue()); return; }
    if (runnerIsGone(this)) { cx.spawn(() => this.takeQueueOver()); return; }
    if (!cards || !isQueueAwake(this)) return;
    if (this.queue.items.length ? !isRunner(this) : !mayRun(this)) return;
    if (this.queue.items.length) keepLease(this);
    this.takeQueueActs(cx);
    dropGoneWorlds(this, cx);
    for (const item of this.queue.items) if (!isRunning(this, item.id)) followSafely(this, item, cards, cx);
    for (const item of startsNow(this, this.queue, cards)) this.beginQueued(item, cx);
    this.publishQueue(cards);
  },

  queueRows(worldId, cards, now) {
    const shown = isRunner(this) ? null : shared(START_QUEUE);
    if (shown) return shown.worlds?.[worldId] ?? null;
    return this.queue ? worldQueue(this, worldId, cards, now) : undefined;
  },

  publishQueue(cards) {
    const worlds = {}, now = Date.now();
    for (const { id } of this.config.worlds) {
      const queue = worldQueue(this, id, cards, now);
      if (queue) worlds[id] = queue;
    }
    this.queueShownRows = Object.keys(worlds).length > 0;
    this.queueShownOnce = true;
    if (this.queueShownRows || shared(START_QUEUE)) this.share(START_QUEUE, { worlds });
  },
};
