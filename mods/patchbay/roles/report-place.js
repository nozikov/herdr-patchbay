import { shared } from "herdr";
import { askerNow } from "../lib/start-queue.js";
import { staleBoot } from "../lib/jump.js";
import { isOf } from "../lib/owner-asks.js";
import { isSilentTerm } from "../lib/live.js";
import { isPastKeeping } from "../lib/reports-kept.js";
import { REPORT_KEEP_MS, coordinatorFor, heldByCleanSlate, reportTarget, silentIsBusy, waitsOutTurn } from "../lib/coordinator-report.js";
import { isLive, sessionCard, statusOf } from "./answer-wake.js";
import { placedTerminals } from "./placed.js";
import { canTell } from "./queue-lease.js";
import { SESSIONS_BOARD } from "./shared.js";

export function reportCards(view) {
  const board = shared(SESSIONS_BOARD);
  return view.config && Array.isArray(board?.cards) && !staleBoot(board, view.keysStart) ? board.cards : null;
}

export const isHeld = (card, target, worldId) => heldByCleanSlate(shared(SESSIONS_BOARD)?.slates, { card, target, worldId, now: Date.now() });

const isSilentHere = (target) => isSilentTerm(placedTerminals().find((t) => t.address === target.address));

export function turnHolds(entry, target) {
  if (!target) return false;
  const status = statusOf(target);
  return status === null ? isSilentHere(target) && silentIsBusy(target) : waitsOutTurn(entry, status);
}

function parentOrCoordinator(view, { entry, card, cards }) {
  const parent = (cards ?? []).find((item) => !item.closed && item.address && isOf(entry.meant, item));
  if (parent) return parent;
  const target = reportTarget(cards, card, entry.worldId);
  const isParentStillComing = entry.meant && target?.id !== card?.startedFrom && !canTell(view);
  return isParentStillComing ? null : target;
}

export function placeOfEntry(view, entry, cards) {
  if (entry.to) {
    const card = sessionCard(cards, entry.to);
    return { card, target: isLive(card) ? card : null };
  }
  if (entry.ask || entry.blockOf) return { card: null, target: coordinatorFor(cards, entry.worldId) };
  const card = entry.queued ? { startedFrom: askerNow(cards, entry.parent)?.id } : (cards ?? []).find((item) => item.id === entry.cardId);
  return { card, target: parentOrCoordinator(view, { entry, card, cards }) };
}

export function findsNobody(view, entry, target) {
  if (target) {
    if (entry.nobodyAt) Object.assign(entry, { nobodyAt: undefined, undelivered: undefined });
    return false;
  }
  entry.nobodyAt ??= Date.now();
  if (!entry.undelivered && Date.now() - entry.nobodyAt >= REPORT_KEEP_MS) { entry.undelivered = true; view.areReportsChanged = true; }
  return true;
}

const isOfWorldGone = (view, entry) => Boolean(entry.undelivered) && !view.config?.worlds.some((world) => world.id === entry.worldId);

export const isOverForGood = (view, entry) => isPastKeeping(entry, Date.now()) || isOfWorldGone(view, entry);
