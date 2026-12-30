import { shared } from "herdr";
import { askerOf } from "../lib/state-summary.js";
import { PHASES, newItem, sameWake, startingNow, waitingIn } from "../lib/start-queue.js";
import { QUEUE_NOT_READ, QUEUE_NOT_SAVED, alreadyQueued, alreadyStarting, notInLine, otherWakeQueued, queuedText } from "../lib/queue-texts.js";
import { WAKE_ANSWER_BY_MS, WAKE_GIVE_UP_MS, WAKE_OFF_ERROR, WAKE_SESSION_ERROR, alreadyAwake, closedAnswer, dialogAnswer, heldBack, noFolderError, tooLateAnswer, unsureAnswer,
  wakeTarget, wakeText, wokenAnswer } from "../lib/session-wake.js";
import { staleBoot } from "../lib/jump.js";
import { folderExists, writeAnswer } from "../io.js";
import { ANSWER_LATER, NOT_LISTED } from "./agent-asks.js";
import { IN_A_DIALOG, answersAhead, giveTimeToStart, isLive, isUp, sessionCard, statusOf, takenPlaces, wakeFor } from "./answer-wake.js";
import { nextAskedAt } from "./start-queue.js";
import { cancelQueued } from "./agent-start.js";
import { canTell } from "./queue-lease.js";
import { isMoving } from "./update-hold.js";
import { SESSIONS_BOARD } from "./shared.js";

const hasText = (entry) => Boolean(entry.text);

const tellWaker = (view, { wake }, answer, cx) => cx.spawn(async () => { await (wake.item ? view.wakeOver(wake.item, answer) : writeAnswer(wake.name, answer)); });

export function endWake(view, entry, answer, cx) {
  view.reportsWaiting = view.reportsWaiting.filter((item) => item !== entry);
  if (entry.told) return;
  entry.told = true;
  tellWaker(view, entry, answer, cx);
}

export const endWoken = (view, entry, target, cx) => endWake(view, entry, wokenAnswer(target, hasText(entry)), cx);
export const endUnsureWake = (view, entry, target, cx) => endWake(view, entry, unsureAnswer(target), cx);

export function tellLateWakes(view, cards, cx) {
  for (const entry of view.reportsWaiting) {
    if (!entry.wake || !entry.sending || entry.told || Date.now() < entry.wake.at + WAKE_ANSWER_BY_MS) continue;
    const card = sessionCard(cards, entry.to);
    entry.told = true;
    tellWaker(view, entry, unsureAnswer(card ?? entry.to), cx);
  }
}

function endedEarly(entry, card, target) {
  const held = card ? heldBack(card) : null;
  if (held) return { ok: false, error: held };
  if (entry.opened && card?.closed) return closedAnswer(card, hasText(entry));
  if (Date.now() >= entry.wake.at + WAKE_GIVE_UP_MS) return tooLateAnswer(entry.to.name, target, hasText(entry));
  return target && statusOf(target) === IN_A_DIALOG ? dialogAnswer(target, hasText(entry)) : null;
}

function cutInTyping(view, entry, { card, target }, cx) {
  const isOver = (card && heldBack(card)) || Date.now() >= entry.wake.at + WAKE_GIVE_UP_MS;
  if (isOver) { endUnsureWake(view, entry, card ?? entry.to, cx); return null; }
  return target && !view.reportsSending.has(target.address) ? target : null;
}

export function readyWake(view, entry, cards, cx) {
  if (!cards) return null;
  const card = sessionCard(cards, entry.to), target = isLive(card) ? card : null;
  if (isMoving(card?.id)) return null;
  if (entry.out) return cutInTyping(view, entry, { card, target }, cx);
  const early = endedEarly(entry, card, target);
  if (early) { endWake(view, entry, early, cx); return null; }
  if (target) entry.opened = true;
  if (!target && card?.resumable) wakeFor(view, entry, { card, cards });
  if (!target || view.reportsSending.has(target.address)) return null;
  if (isUp(entry, target, statusOf(target))) return target;
  giveTimeToStart(entry);
  return null;
}

function requestOf(view, ask) {
  const board = shared(SESSIONS_BOARD), { config } = view;
  if (!config || !Array.isArray(board?.cards) || staleBoot(board, view.keysStart)) return { error: NOT_LISTED };
  const { cards } = board, who = askerOf(config, cards, ask);
  if (who.error || !who.card) return { error: WAKE_SESSION_ERROR };
  const { card, error } = wakeTarget(cards, { ...who.card, worldId: who.worldId }, ask.args?.session);
  return error ? { error } : { who, card, cards };
}

function hasRoomNow(view, cards, worldId) {
  const ahead = waitingIn(view.queue, worldId, Date.now()).length + answersAhead(view, cards, worldId);
  return takenPlaces(view, cards, worldId).length + ahead < view.config.sessionStarts.limit;
}

function wakeAlready(view, same, text) {
  const place = waitingIn(view.queue, same.worldId, Date.now()).findIndex((item) => item.id === same.id) + 1;
  if (same.phase !== PHASES.waiting) return { ok: true, text: alreadyStarting(same) };
  return same.text === text ? { ok: true, text: alreadyQueued(same, place, false) } : { ok: false, error: otherWakeQueued(same, place) };
}

const parentOf = ({ card, coordinator }) => ({ id: card.id, address: card.address, name: card.name, coordinator });

async function lineUpWake(view, { who, card, cards }, text) {
  const same = sameWake(view.queue, card.id), at = nextAskedAt(view), { worldId } = who;
  if (same && same.phase !== PHASES.failed) return wakeAlready(view, same, text);
  const item = newItem({ id: `q${at}`, at, kind: "wake", worldId, projectId: card.projectId ?? null, name: card.name, args: {}, priority: card.priority,
    parent: parentOf(who), session: { id: card.id, name: card.name }, text });
  const saved = await view.editQueue((doc) => ({ ...doc, items: [...doc.items.filter((x) => x !== same), item] }));
  if (!saved) return { ok: false, error: QUEUE_NOT_SAVED };
  const place = waitingIn(view.queue, worldId, Date.now()).findIndex((x) => x.id === item.id) + 1, taken = takenPlaces(view, cards, worldId);
  return { ok: true, text: queuedText(item, { place, taken, starting: startingNow(view.queue), hasRoom: false, isSettling: !canTell(view) }) };
}

async function refusedWake(view, { card }) {
  if (!view.config.sessionStarts.on) return WAKE_OFF_ERROR;
  if (!card.dir || !await folderExists(card.dir)) return noFolderError(card);
  return null;
}

export const agentWakeMethods = {
  async queueWake(ask, cx, name) {
    const request = requestOf(this, ask);
    if (request.error) return { ok: false, error: request.error };
    const { who, card } = request, world = this.config.worlds.find((item) => item.id === who.worldId);
    const text = wakeText(who, world.name || world.id, ask.args?.text);
    if (ask.args?.cancel === true) return this.cancelWake(request, cx);
    if (isLive(card)) return alreadyAwake(card, Boolean(text));
    const error = await refusedWake(this, request);
    if (error) return { ok: false, error };
    if (!await this.queueInTime(cx)) return { ok: false, error: QUEUE_NOT_READ };
    if (!canTell(this) || sameWake(this.queue, card.id) || !hasRoomNow(this, request.cards, who.worldId)) {
      const answer = await lineUpWake(this, request, text);
      this.reportsTick(cx);
      return answer;
    }
    const at = Date.now();
    this.reportsWaiting.push({ worldId: who.worldId, to: { id: card.id, name: card.name }, wake: { name, at }, granted: true, text, until: at + WAKE_GIVE_UP_MS });
    this.reportsTick(cx);
    return null;
  },

  async cancelWake({ who, card, cards }, cx) {
    if (!await this.queueInTime(cx)) return { ok: false, error: QUEUE_NOT_READ };
    const same = sameWake(this.queue, card.id);
    return same ? cancelQueued(this, same, { parent: parentOf(who), cards }) : { ok: false, error: notInLine(card.name) };
  },

  wakeAnswer(ask, cx, name) {
    cx.spawn(async (cx) => {
      const answer = await this.queueWake(ask, cx, name);
      if (answer) await writeAnswer(name, answer);
    });
    return ANSWER_LATER;
  },
};
