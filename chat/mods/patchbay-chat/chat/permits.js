import { hc } from "herdr";
import { adapterFor } from "../agents/index.js";
import { newAnswer } from "../questions.js";
import { askOf } from "../permit-ask.js";
import { held, newRun } from "../run-mark.js";
import { openLogAsk } from "../ui/question-form.js";
import { pressed, permitRuns } from "./shared.js";
import { lost, readScreen } from "./answer.js";

const READ_EVERY_MS = 1000, READ_DEAD_MS = 30000, PRESS_DEAD_MS = 45000;
const SCREEN_FRESH_MS = 2500, CONFIRM_EVERY_MS = 300, CONFIRM_READS = 8;
const PRESSED_MIN_MS = 10000, NOTE_MS = 20000;

async function pendingCalls(chat, ad) {
  const { tail, conv } = chat, open = conv?.unanswered?.() ?? [];
  if (!tail?.path || !open.length) return [];
  if (chat.permitCalls?.path !== tail.path) chat.permitCalls = { path: tail.path, at: new Map() };
  const kept = chat.permitCalls.at, offs = [...new Set(open.map((o) => o.off))];
  for (const off of kept.keys()) if (!offs.includes(off)) kept.delete(off);
  const missing = offs.filter((off) => !kept.has(off));
  if (missing.length) for (const [off, line] of await tail.results(missing).catch(() => new Map())) kept.set(off, ad.callsOf(line));
  const ids = new Set(open.map((o) => o.id));
  return [...kept.values()].flat().filter((c) => ids.has(c.id));
}

async function requestNow(chat, ad, addr) {
  const screen = await readScreen(addr), dialog = ad.read(screen);
  return { screen, request: dialog ? ad.requestOf(dialog, await pendingCalls(chat, ad)) : null };
}

const otherCalls = (a, b) => a.calls.length > 0 && b.calls.length > 0 && !a.calls.some((id) => b.calls.includes(id));
const same = (a, b) => Boolean(a && b) && a.key === b.key && !otherCalls(a, b);
const wasPressed = (addr, request) => same(pressed.get(addr)?.request, request);

function settlePressed(addr, screen, request) {
  const p = pressed.get(addr);
  if (p && screen && !same(p.request, request) && Date.now() - p.at >= PRESSED_MIN_MS) pressed.delete(addr);
}

function show(chat, ask, cx) {
  const had = chat.permit ?? null;
  if (!had && !ask) return;
  chat.permit = ask;
  if (ask) chat.ans = chat.ans?.id === ask.id ? chat.ans : newAnswer(ask);
  else if (chat.ans?.id === had.id) chat.ans = null;
  if (had?.id !== ask?.id || had?.permit.left !== ask?.permit.left) cx.notify();
}

async function look(chat, ad, addr, run, cx) {
  const { screen, request } = await requestNow(chat, ad, addr);
  if (chat.addr !== addr || chat.permitRead !== run || held(permitRuns.get(addr)) || screen === null) return;
  settlePressed(addr, screen, request);
  const shown = same(chat.permit?.permit, request) ? chat.permit.id : null;
  const ask = request && !wasPressed(addr, request) ? askOf(request, addr, ad.wordsFor, chat.tk.text, shown) : null;
  show(chat, ask && ask.id !== chat.ansOff ? ask : null, cx);
}

const mayAsk = (chat, blocked) => blocked && !chat.side && !openLogAsk(chat);
const readingNow = (chat) => held(chat.permitRead) && chat.permitRead.addr === chat.addr;
const readLately = (chat) => Date.now() - (chat.permitAt ?? 0) < READ_EVERY_MS;

export function permitTick(chat, cx, blocked) {
  const ad = adapterFor(chat.kind)?.permissions, asks = Boolean(ad) && mayAsk(chat, blocked), addr = chat.addr;
  if (!asks || (chat.permit && chat.permit.addr !== addr)) show(chat, null, cx);
  if (!asks || held(permitRuns.get(addr)) || readingNow(chat) || readLately(chat)) return;
  chat.permitAt = Date.now();
  const run = chat.permitRead = { ...newRun(READ_DEAD_MS), addr };
  cx.spawn(async (cx) => {
    try { await look(chat, ad, addr, run, cx); } catch {}
    if (chat.permitRead === run) chat.permitRead = null;
  });
}

async function stillOpen(chat, ad, addr, asked, cx) {
  for (let i = 0; i < CONFIRM_READS; i++) {
    await cx.sleep(CONFIRM_EVERY_MS);
    const { screen, request } = await requestNow(chat, ad, addr);
    if (screen && !same(asked, request)) return false;
  }
  return true;
}

async function pressOnce(chat, ad, { addr, asked, index, run }, cx) {
  const from = Date.now(), { request } = await requestNow(chat, ad, addr), keys = ad.key(index);
  if (permitRuns.get(addr) !== run || !held(run) || chat.addr !== addr || !keys) return "lost";
  if (!same(asked, request) || !request.complete || wasPressed(addr, request)) return "lost";
  if (Date.now() - from > SCREEN_FRESH_MS) return "slow";
  pressed.set(addr, { request, at: Date.now() });
  await hc(["keys", addr, ...keys]).catch(() => null);
  return (await stillOpen(chat, ad, addr, request, cx)) ? "doubt" : "done";
}

function ended(chat, ask, how) {
  const T = chat.tk.text;
  if (how === "slow") { chat.ansNote = { text: T["permit.slow"], until: Date.now() + NOTE_MS }; return; }
  if (how !== "done") lost(chat, ask, how === "doubt" ? T.answerUnsure : T["permit.changed"]);
  if (chat.ans?.id === ask.id) chat.ans = null;
  if (chat.permit?.id === ask.id) chat.permit = null;
}

export function permitAnswer(chat, act, ask, cx) {
  const ad = adapterFor(chat.kind)?.permissions, picks = chat.ans.picks[0] ?? [], addr = chat.addr, asked = ask.permit;
  if (act.type !== "submit" || !ad || !asked.complete || picks.length !== 1 || held(permitRuns.get(addr)) || wasPressed(addr, asked)) return;
  const run = newRun(PRESS_DEAD_MS);
  permitRuns.set(addr, run);
  cx.spawn(async (cx) => {
    const how = await pressOnce(chat, ad, { addr, asked, index: picks[0], run }, cx).catch(() => "lost");
    if (permitRuns.get(addr) === run) permitRuns.delete(addr);
    if (chat.addr === addr) ended(chat, ask, how);
    cx.notify();
  });
  cx.notify();
}
