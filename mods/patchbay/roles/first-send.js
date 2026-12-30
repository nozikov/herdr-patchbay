import { shared, setShared, notify, hc } from "herdr";
import { terminals, spaces } from "./now.js";
import { FIRST, firstTarget, firstStep, firstArgs, firstSent, foundAbsent } from "../lib/first-message.js";
import { cutShort, unsettled } from "../lib/arrival.js";
import { hold, isHeld } from "../lib/hold.js";
import { t } from "../lib/i18n.js";
import { tabOfTerm } from "../lib/term-place.js";
import { firstArrived } from "./first-arrival.js";

const SEND_HELD_MS = 120000;

function reserveBefore(entry, reserved) {
  const before = [...new Set([...(entry.before ?? []), ...reserved])];
  if (before.length === (entry.before ?? []).length) return entry;
  return { ...entry, before };
}

function matchEntry(ctx, entry) {
  const target = firstTarget(entry, ctx.terms, ctx.spaceList, ctx.taken);
  if (!target) return { entry, target, changed: false };
  ctx.taken.add(target.address);
  let matched = entry;
  let changed = false;
  if (!matched.tab) {
    const { before: _before, ...rest } = matched;
    matched = { ...rest, tab: tabOfTerm(ctx.terms.find((term) => term.address === target.address)) };
    changed = true;
  }
  ctx.reservedTabs.add(matched.tab);
  return { entry: matched, target, changed };
}

const holdName = (entry) => `first ${entry.at}`;

async function typeFirst(address, text) {
  try {
    const result = await hc(firstArgs(address, text));
    if (firstSent(result)) return "sent";
    return unsettled(result) ? "late" : "refused";
  } catch (e) { return cutShort(e) ? "late" : "refused"; }
}

function changeEntry(entry, change) {
  const current = shared(FIRST);
  if (!Array.isArray(current) || !current.some((e) => e.at === entry.at)) return;
  setShared(FIRST, current.flatMap((e) => (e.at === entry.at ? change(e) : [e])));
}

const forgotten = () => [];
const isQueued = (entry) => Boolean(entry.startedBy);
const lost = (why) => ({ out: _out, ...entry }) => (isQueued(entry) ? [{ ...entry, lost: why }] : []);
const held = ({ absentAt: _at, ...entry }) => ({ ...entry, heldAt: Date.now(), looks: 0 });
const refused = ({ out: _out, ...entry }) => [entry];
const absent = (entry) => [foundAbsent(entry, Date.now())];

function endFirst(view, entry, end, cx) {
  if (end === "absent" || end === "refused") {
    changeEntry(entry, end === "absent" ? absent : refused);
    view.firstState.set(entry.at, { triedAt: Date.now(), bareAt: null });
    return;
  }
  changeEntry(entry, end === "unsure" ? lost("unsure") : forgotten);
  view.firstState.delete(entry.at);
  if (end === "unsure") unsureFirst(view, entry, cx);
}

function whoIs(view, target) {
  const live = view.live?.find((a) => a.address === target.address);
  const term = terminals().find((x) => x.address === target.address);
  return { address: target.address, id: live?.id, program: term?.program };
}

function deliver(view, { entry, target, looks }, cx) {
  const sending = hold(view, holdName(entry), SEND_HELD_MS);
  if (!sending) return;
  cx.spawn(async (cx) => {
    let end = looks ? "late" : await typeFirst(target.address, entry.text);
    if (end === "late") end = await firstArrived(whoIs(view, target), entry.out, cx, () => sending.longer(SEND_HELD_MS));
    if (!sending.held() && end !== "sent") return;
    endFirst(view, entry, end, cx);
    sending.free();
  });
}

function stepEntry(view, ctx, entry, target, cx) {
  const state = view.firstState.get(entry.at) ?? { triedAt: 0, bareAt: null };
  state.bareAt = target?.bare ? state.bareAt ?? Date.now() : null;
  view.firstState.set(entry.at, state);
  const step = firstStep(entry, target, ctx.tabs, { ...state, sending: isHeld(view, holdName(entry)) }, Date.now());
  if (step === "drop") return lost("closed")(entry)[0] ?? null;
  if (step === "fail") return failFirst(view, entry, cx);
  if (step !== "send" && step !== "look") return entry;
  const marked = step === "send" ? { ...entry, out: { at: Date.now(), typed: entry.text } } : entry;
  ctx.deliveries.push({ entry: marked, target, looks: step === "look" });
  return marked;
}

function failFirst(view, entry, cx) {
  if (entry.heldAt) {
    unsureFirst(view, entry, cx);
    return lost("unsure")(entry)[0];
  }
  failedFirst(view, entry, cx);
  return isQueued(entry) ? held(entry) : null;
}

function unsureFirst(view, entry, cx) {
  const lang = view.config.language;
  if (!entry.startedBy) cx.write_to_clipboard(entry.text);
  notify({ title: entry.startedBy ? t(lang, "first.unsure.started", { name: entry.name }) : t(lang, "first.unsure"),
    body: t(lang, entry.startedBy ? "first.unsure.started.body" : "first.unsure.body"), level: "warning" });
}

function failedFirst(view, entry, cx) {
  const lang = view.config.language;
  if (entry.startedBy) {
    notify({ title: t(lang, "first.held", { name: entry.name }), body: t(lang, "first.held.body"), level: "warning" });
    return;
  }
  cx.write_to_clipboard(entry.text);
  notify({ title: t(lang, "first.failed"), body: t(lang, "first.failed.body"), level: "warning" });
}

export const firstMethods = {
  deliverFirst(cx) {
    const entries = shared(FIRST);
    this.firstState ??= new Map();
    if (!Array.isArray(entries) || !entries.length) { this.firstState.clear(); return; }
    const spaceList = spaces();
    const terms = terminals();
    const tabs = new Set(spaceList.flatMap((s) => (s.tabs ?? []).map((tab) => tab.id)));
    const ctx = { spaceList, terms, tabs, taken: new Set(), deliveries: [], reservedTabs: new Set(entries.filter((e) => e.tab).map((e) => e.tab)) };
    let keep = [];
    let changed = false;
    for (const queued of entries) {
      const reserved = queued.tab ? queued : reserveBefore(queued, ctx.reservedTabs);
      const { entry, target, changed: retabbed } = matchEntry(ctx, reserved);
      if (reserved !== queued || retabbed) changed = true;
      const kept = stepEntry(this, ctx, entry, target, cx);
      if (kept) keep.push(kept);
      if (kept !== entry) changed = true;
    }
    keep = keep.map((entry) => {
      if (entry.tab) return entry;
      const reserved = reserveBefore(entry, ctx.reservedTabs);
      if (reserved !== entry) changed = true;
      return reserved;
    });
    if (changed || keep.length !== entries.length) setShared(FIRST, keep);
    for (const delivery of ctx.deliveries) deliver(this, delivery, cx);
    const kept = new Set(keep.map((e) => e.at));
    for (const key of this.firstState.keys()) if (!kept.has(key)) this.firstState.delete(key);
  },
};
