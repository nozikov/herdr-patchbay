import { isMoving, isUnopened } from "./update-hold.js";
import { shared, setShared } from "herdr";
import { placedTerminals } from "./placed.js";
import { readsBox } from "../lib/sleep-rules.js";
import { isSilentTerm } from "../lib/live.js";
import { askerOf } from "../lib/state-summary.js";
import { staleBoot } from "../lib/jump.js";
import { sendSurely, sendOnceMore } from "./sure-send.js";
import { forgetUnseen, noteSeen, noteUnseen } from "./report-unseen.js";
import { noteMissed } from "./reports-missed.js";
import { keepWaiting, takeFromDisk, takeKept } from "./reports-kept.js";
import { waitsForReturn } from "../lib/reports-kept.js";
import { boxForReports } from "./report-box.js";
import { FREE, UNSEEN } from "./box-look.js";
import { reportText, reportState, reportTarget, coordinatorFor, heldByCleanSlate, ownerLeads, waitsOutTurn, silentIsBusy, bundleText, BUNDLE_MAX, REPORT_KEEP_MS, REPORT_SEND_WAIT_MS, ANSWER_TRY_MS } from "../lib/coordinator-report.js";
import { REPORT_SESSION_ERROR, REPORT_OWNER_LEADS, REPORT_COORDINATOR_ERROR, noReportCoordinator, reportDelivered, reportQueued, reportHeld, reportAfterTurn, reportAfterDraft, reportExpired, sentAgain, reportRecipient } from "../lib/coordinator-texts.js";
import { noteBlockNews } from "./block-news.js";
import { keepCard } from "./report-cards.js";
import { askerNow } from "../lib/start-queue.js";
import { IN_A_DIALOG, giveTimeToStart, holdAnswer, isBlockedSince, isLive, isUp, keepPlaceAWhile, sessionCard, statusOf, wakeFor } from "./answer-wake.js";
import { endUnsureWake, endWoken, readyWake, tellLateWakes } from "./agent-wake.js";
import { postAct } from "./session-acts.js";
import { isRunner } from "./queue-lease.js";
import { SESSIONS_BOARD, REPORTS_SENDING, SEND_LOST_MS } from "./shared.js";
import { NOT_LISTED } from "./agent-asks.js";


function reportCards(view) {
  const board = shared(SESSIONS_BOARD);
  return view.config && Array.isArray(board?.cards) && !staleBoot(board, view.keysStart) ? board.cards : null;
}

function reportRequest(view, ask) {
  const cards = reportCards(view);
  if (!cards) return { error: NOT_LISTED };
  const who = askerOf(view.config, cards, ask);
  if (who.error || !who.card) return { error: REPORT_SESSION_ERROR };
  if (who.coordinator) return { error: REPORT_COORDINATOR_ERROR };
  const world = view.config.worlds.find((item) => item.id === who.worldId);
  const worldName = world.name || world.id;
  const target = reportTarget(cards, who.card, world.id);
  const state = reportState(ask.args?.state);
  if (ownerLeads(who.card, target)) return { kept: REPORT_OWNER_LEADS, card: who.card, state };
  const held = isHeld(who.card, target, world.id);
  if (!target && !held) return { error: noReportCoordinator(worldName) };
  const project = world.projects.find((item) => item.id === who.card.projectId);
  return { worldId: world.id, worldName, card: who.card, target, held, state, text: reportText(who.card, ask.args?.text, project?.name || project?.id, state) };
}

function isHeld(card, target, worldId) {
  return heldByCleanSlate(shared(SESSIONS_BOARD)?.slates, { card, target, worldId, now: Date.now() });
}

const isSilentHere = (target) => isSilentTerm(placedTerminals().find((t) => t.address === target.address));

function turnHolds(entry, target) {
  if (!target) return false;
  const status = statusOf(target);
  return status === null ? isSilentHere(target) && silentIsBusy(target) : waitsOutTurn(entry, status);
}

const tellSending = (view) => setShared(REPORTS_SENDING, Object.fromEntries([...view.reportsSending].map(([address, { at }]) => [address, at])));

function lettingGoOfLost(view, now) {
  for (const [address, run] of view.reportsSending) {
    if (now - run.at < SEND_LOST_MS) continue;
    view.reportsSending.delete(address);
    tellSending(view);
    for (const entry of run.entries) Object.assign(entry, { sending: false, until: now + REPORT_KEEP_MS });
  }
}

function removeReports(view, entries) {
  view.reportsWaiting = view.reportsWaiting.filter((item) => !entries.includes(item));
}

function giveUp(view, entry, target) {
  removeReports(view, [entry]);
  if (entry.queued && !entry.doubt) return;
  if (entry.queued) view.queueTold(entry);
  if (entry.ask) view.answerExpired(entry, target);
  else noteMissed(entry, target);
}

function endUnknown(view, entries, { target, out, cx }) {
  for (const entry of entries) {
    if (entry.wake) endUnsureWake(view, entry, target, cx);
    else if (entry.ask || entry.doubt) giveUp(view, entry, target);
    else Object.assign(entry, { doubt: out, text: sentAgain(entry.text), until: Date.now() + REPORT_KEEP_MS });
  }
}

const WRITE_WAIT_MS = 3000;
const keptSoon = (view, cx) => Promise.race([keepWaiting(view, true), cx.sleep(WRITE_WAIT_MS)]);
const isLookedAtFirst = ([entry], target) => !entry.out && readsBox(target.program?.key) && statusOf(target) !== IN_A_DIALOG;

function waitLonger(entry, look) {
  const isHeldByDraft = look !== UNSEEN && !entry.wake;
  Object.assign(entry, { sending: false, draft: isHeldByDraft || undefined });
  if (entry.to && !isHeldByDraft) giveTimeToStart(entry);
  else entry.until = Date.now() + REPORT_KEEP_MS;
}

async function mayType(view, run, target, cx) {
  const look = await boxForReports(view, target, cx).catch(() => UNSEEN);
  if (view.reportsSending.get(target.address) !== run) return false;
  if (look === FREE) { noteSeen(target); return true; }
  noteUnseen(view, target, look);
  view.reportsSending.delete(target.address);
  tellSending(view);
  for (const entry of run.entries) waitLonger(entry, look);
  return false;
}

async function sendWhole(entries, { target, out, before }, cx) {
  const { doubt } = entries[0];
  if (!out.typed) return { code: 0 };
  return doubt && !before ? sendOnceMore(target, out, doubt, cx) : sendSurely(target, out, cx, Boolean(before));
}

function liftBlock(target, entries) {
  const answeredAt = Math.max(...entries.filter((entry) => entry.to && entry.ask).map((entry) => entry.ask.at));
  if (target.parked && Number.isFinite(answeredAt)) postAct("unpark", target.id, { upTo: answeredAt });
}

async function tellQueue(view, entries) {
  for (const entry of entries) if (entry.queued) await view.queueTold(entry);
}

async function afterSent(view, entries, target, cx) {
  for (const entry of entries) keepPlaceAWhile(view, entry);
  removeReports(view, entries);
  keepWaiting(view);
  await view.answersSent(entries);
  liftBlock(target, entries);
  for (const entry of entries) if (entry.wake) endWoken(view, entry, target, cx);
  await tellQueue(view, entries);
}

async function deliverBundle(view, run, target, cx) {
  const { entries } = run;
  if (isLookedAtFirst(entries, target) && !await mayType(view, run, target, cx)) return false;
  const before = entries[0].out ?? null, out = before ?? { at: Date.now(), typed: bundleText(entries) };
  for (const entry of entries) Object.assign(entry, { out, draft: undefined });
  await keptSoon(view, cx);
  const result = await sendWhole(entries, { target, out, before }, cx).catch(() => ({ code: null, unsure: true }));
  const sent = result.code === 0, current = view.reportsSending.get(target.address);
  if (current !== run && !sent) return false;
  if (current?.entries[0] === entries[0]) { view.reportsSending.delete(target.address); tellSending(view); }
  for (const entry of entries) Object.assign(entry, { sending: false, code: result.code, unsure: result.unsure === true, out: undefined });
  if (result.unsure) endUnknown(view, entries, { target, out, cx });
  if (sent) await afterSent(view, entries, target, cx);
  else keepWaiting(view, true);
  return sent;
}

function sendBundle(view, entries, target, cx) {
  const run = { at: Date.now(), entries };
  view.reportsSending.set(target.address, run);
  tellSending(view);
  for (const entry of entries) Object.assign(entry, { sending: true, triedAt: run.at });
  return new Promise((resolve) => {
    cx.spawn(async (cx) => { resolve(await deliverBundle(view, run, target, cx)); });
  });
}

function placeOfEntry(entry, cards) {
  if (entry.to) {
    const card = sessionCard(cards, entry.to);
    return { card, target: isLive(card) ? card : null };
  }
  if (entry.ask || entry.blockOf) return { card: null, target: coordinatorFor(cards, entry.worldId) };
  const card = entry.queued ? { startedFrom: askerNow(cards, entry.parent)?.id } : (cards ?? []).find((item) => item.id === entry.cardId);
  return { card, target: reportTarget(cards, card, entry.worldId) };
}

function expired(view, entry, target) {
  if (Date.now() < entry.until) return false;
  if (!entry.ask) console.log(reportExpired(entry.worldId));
  giveUp(view, entry, target);
  return true;
}

function keptByOwner(entry, cards) {
  if (entry.ask || entry.sending || entry.out) return false;
  const card = (cards ?? []).find((item) => item.id === entry.cardId);
  return ownerLeads(card, entry.blockOf ? null : reportTarget(cards, card, entry.worldId));
}

const isOfOtherWindow = (view, entry) => Boolean(entry.queued) && !entry.sending && !entry.out && !isRunner(view);

function readySession(view, entry, cards) {
  const { card, target } = placeOfEntry(entry, cards);
  if (isMoving(card?.id) || isUnopened(card?.id)) { holdAnswer(entry); return null; }
  if (isBlockedSince(card, entry)) { holdAnswer(entry); return null; }
  if (target) entry.noRoomSince = undefined;
  else if (card?.resumable) wakeFor(view, entry, { card, cards });
  if (turnHolds(entry, target)) {
    Object.assign(entry, { until: Date.now() + ANSWER_TRY_MS, draft: undefined });
    return null;
  }
  if (expired(view, entry, target) || !target || view.reportsSending.has(target.address)) return null;
  if (isUp(entry, target, statusOf(target))) return target;
  giveTimeToStart(entry);
  return null;
}

const isOwedLook = (entry, target) => readsBox(target?.program?.key) && (entry.triedAt ?? 0) < entry.until;

function readyTarget(view, entry, cards, cx) {
  if (entry.wake) return readyWake(view, entry, cards, cx);
  if (entry.to) return readySession(view, entry, cards);
  const { card, target } = placeOfEntry(entry, cards);
  if (isHeld(card, target, entry.worldId) || turnHolds(entry, target)) {
    Object.assign(entry, { until: Date.now() + (entry.ask ? ANSWER_TRY_MS : REPORT_KEEP_MS), draft: undefined });
    return null;
  }
  if (!target && waitsForReturn(entry, Date.now())) return null;
  const isGivenUp = !isOwedLook(entry, target) && expired(view, entry, target);
  return isGivenUp || !target || view.reportsSending.has(target.address) ? null : target;
}

function forgetEndedWaits(view, cards) {
  const isNoneWaiting = view.reportsWaiting.length === 0;
  if (!cards || (isNoneWaiting && view.areWaitsForgotten)) return;
  view.areWaitsForgotten = isNoneWaiting;
  const awaited = new Set(view.reportsWaiting.map((entry) => placeOfEntry(entry, cards).target?.id));
  forgetUnseen((id) => !awaited.has(id));
}

const sameSend = (first, entry) => !first || (!first.wake && !entry.wake && first.out?.at === entry.out?.at && first.doubt?.at === entry.doubt?.at);

function queuedText(to, { held, working, drafted }) {
  if (held) return reportHeld(to);
  if (drafted) return reportAfterDraft(to);
  return working ? reportAfterTurn(to) : reportQueued(to);
}

export const agentReportMethods = {
  initReports() {
    takeKept(this);
    this.reportsSending = new Map();
    this.answersGone = new Map();
  },

  takeReportsFromDisk() {
    return takeFromDisk(this);
  },

  async reportAnswer(ask, cx) {
    const request = reportRequest(this, ask);
    if (request.error) return { ok: false, error: request.error };
    if (request.card.talk && request.state === "done") postAct("talkDone", request.card.id);
    if (request.kept) return { ok: true, text: request.kept };
    const { worldId, card, text, target, held } = request, cardId = card.id;
    keepCard(cx, { config: this.config, text, card, kind: request.state ?? "report" });
    const cards = reportCards(this), address = target?.address;
    const ahead = this.reportsWaiting.filter((item) => placeOfEntry(item, cards).target?.address === address);
    const behind = this.reportsSending.has(address) || ahead.length > 0;
    const entry = { worldId, cardId, text, at: Date.now(), until: Date.now() + REPORT_KEEP_MS };
    this.reportsWaiting.push(entry);
    keepWaiting(this);
    const to = reportRecipient(target, request.worldName, held);
    const working = turnHolds(entry, target), drafted = !working && ahead.some((item) => item.draft);
    if (behind || held || working) {
      await keptSoon(this, cx);
      return { ok: true, text: queuedText(to, { held, working, drafted }) };
    }
    const sent = await Promise.race([sendBundle(this, [entry], target, cx), cx.sleep(REPORT_SEND_WAIT_MS).then(() => false)]);
    if (sent) return { ok: true, text: reportDelivered(to) };
    return { ok: true, text: queuedText(to, { drafted: entry.draft }) };
  },

  reportsTick(cx) {
    lettingGoOfLost(this, Date.now());
    this.queueAnswers(cx);
    const cards = reportCards(this), ready = new Map();
    tellLateWakes(this, cards, cx);
    if (cards) noteBlockNews(this, cards, cx);
    removeReports(this, this.reportsWaiting.filter((entry) => keptByOwner(entry, cards) || isOfOtherWindow(this, entry)));
    for (const entry of [...this.reportsWaiting]) {
      const target = entry.sending ? null : readyTarget(this, entry, cards, cx);
      if (!target) continue;
      const bundle = ready.get(target.address) ?? { target, entries: [] };
      if (bundle.entries.length < BUNDLE_MAX && sameSend(bundle.entries[0], entry)) bundle.entries.push(entry);
      ready.set(target.address, bundle);
    }
    for (const { target, entries } of ready.values()) sendBundle(this, entries, target, cx);
    keepWaiting(this);
    forgetEndedWaits(this, cards);
    this.queueTick(cards, cx);
    this.tellOfRoom();
  },
};
