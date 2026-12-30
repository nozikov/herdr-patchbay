import { shared } from "herdr";
import { askerOf } from "../lib/state-summary.js";
import { limitError } from "../lib/coordinator-start.js";
import { WAKE_ANSWER_BY_MS, WAKE_GIVE_UP_MS, WAKE_OFF_ERROR, WAKE_SESSION_ERROR, alreadyAwake, closedAnswer, dialogAnswer, heldBack, noFolderError, noRoomError, tooLateAnswer, unsureAnswer,
  wakeTarget, wakeText, wokenAnswer } from "../lib/session-wake.js";
import { staleBoot } from "../lib/jump.js";
import { folderExists, writeAnswer } from "../io.js";
import { ANSWER_LATER, NOT_LISTED } from "./agent-asks.js";
import { IN_A_DIALOG, giveTimeToStart, isLive, isUp, sessionCard, statusOf, takenPlaces, wakeFor } from "./answer-wake.js";
import { SESSIONS_BOARD } from "./shared.js";

const hasText = (entry) => Boolean(entry.text);

export function endWake(view, entry, answer, cx) {
  view.reportsWaiting = view.reportsWaiting.filter((item) => item !== entry);
  if (entry.told) return;
  entry.told = true;
  cx.spawn(async () => { await writeAnswer(entry.wake.name, answer); });
}

export const endWoken = (view, entry, target, cx) => endWake(view, entry, wokenAnswer(target, hasText(entry)), cx);
export const endUnsureWake = (view, entry, target, cx) => endWake(view, entry, unsureAnswer(target), cx);

export function tellLateWakes(view, cards, cx) {
  for (const entry of view.reportsWaiting) {
    if (!entry.wake || !entry.sending || entry.told || Date.now() < entry.wake.at + WAKE_ANSWER_BY_MS) continue;
    const card = sessionCard(cards, entry.to);
    entry.told = true;
    cx.spawn(async () => { await writeAnswer(entry.wake.name, unsureAnswer(card ?? entry.to)); });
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

function noRoom(view, cards, worldId) {
  const taken = takenPlaces(view, cards, worldId);
  if (taken.length < view.config.sessionStarts.limit) return null;
  return noRoomError(limitError(view.config.worlds.find((item) => item.id === worldId), taken));
}

async function refusedWake(view, { who, card, cards }) {
  if (!view.config.sessionStarts.on) return WAKE_OFF_ERROR;
  if (!card.dir || !await folderExists(card.dir)) return noFolderError(card);
  return noRoom(view, cards, who.worldId);
}

export const agentWakeMethods = {
  async queueWake(ask, cx, name) {
    const request = requestOf(this, ask);
    if (request.error) return { ok: false, error: request.error };
    const { who, card } = request, world = this.config.worlds.find((item) => item.id === who.worldId);
    const text = wakeText(who, world.name || world.id, ask.args?.text);
    if (isLive(card)) return alreadyAwake(card, Boolean(text));
    const error = await refusedWake(this, request);
    if (error) return { ok: false, error };
    const at = Date.now();
    this.reportsWaiting.push({ worldId: who.worldId, to: { id: card.id, name: card.name }, wake: { name, at }, text, until: at + WAKE_GIVE_UP_MS });
    this.reportsTick(cx);
    return null;
  },

  wakeAnswer(ask, cx, name) {
    cx.spawn(async (cx) => {
      const answer = await this.queueWake(ask, cx, name);
      if (answer) await writeAnswer(name, answer);
    });
    return ANSWER_LATER;
  },
};
