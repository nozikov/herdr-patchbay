import { shared, setShared } from "herdr";
import { slateAt, holdsWords, isUpdating, withWrote, wroteOver } from "../slate.js";
import { SLATES, WROTE, restarting } from "./shared.js";

const slateNow = (addr) => slateAt(shared(SLATES), addr, Date.now());

export const slateHolds = (addr) => holdsWords(slateNow(addr));

export const updatingTo = (addr) => { const slate = slateNow(addr); return isUpdating(slate) ? slate.to : null; };

export const slateSays = (addr, text, key) => slateNow(addr)?.says ?? text[key] ?? "";

export const isAway = (addr) => restarting.has(addr) || updatingTo(addr) !== null;

export const tellWrote = (addr) => setShared(WROTE, withWrote(shared(WROTE), addr, Date.now()));

export function keepTalkFor(addr) {
  const slate = slateNow(addr);
  if (slate && !holdsWords(slate) && !wroteOver(shared(WROTE), slate)) tellWrote(addr);
}

function wordNow(addr) {
  const slate = slateNow(addr);
  if (!slate) return null;
  if (isUpdating(slate)) return slate.asks ? "slate.asks" : "slate.update";
  if (holdsWords(slate)) return "slate.clear";
  return wroteOver(shared(WROTE), slate) ? null : "slate.notebook";
}

export const asksAfterUpdate = (addr) => slateNow(addr)?.asks === true;

const JUST_OPENED_MS = 5000;
const AWAY_OR_WORKING = new Set([undefined, null, "working", "blocked"]);
const mayStart = (chat) => AWAY_OR_WORKING.has(chat.busy()) || Boolean(chat.queues.get(chat.addr)?.length) || Date.now() - (chat.followedAt ?? 0) < JUST_OPENED_MS;

export function slateWord(chat) {
  const { addr } = chat;
  if (!addr || (chat.slateLine !== addr && !mayStart(chat))) return null;
  const word = wordNow(addr);
  chat.slateLine = word ? addr : null;
  return word;
}
