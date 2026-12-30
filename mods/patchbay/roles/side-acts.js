import { shared, notify } from "herdr";
import { readSideRecords, saveSideRecords } from "../io.js";
import { hold, HeldSet } from "../lib/hold.js";
import { quoteCut, parseSideRecords, addRecord, touchRecord, removeRecord, rowsFor, titleOf } from "../lib/side-records.js";
import { t } from "../lib/i18n.js";
import { LATE, SIDE_ACTS } from "./shared.js";

const WRITE_ONLY = new Set(["said", "conv"]);
const SAVE_RETRY = 5000;
const WRITE_HELD_MS = 15000;
const SAVE_HELD_MS = 60000;
const str = (v) => (typeof v === "string" && v ? v : null);

const newestAt = (queue) =>
  (Array.isArray(queue?.acts) ? queue.acts : []).reduce((m, a) => (Number.isFinite(a?.at) && a.at > m ? a.at : m), 0);

const queued = () => (Array.isArray(shared(SIDE_ACTS)?.acts) ? shared(SIDE_ACTS).acts : []);

export function sideInit(view, cx) {
  view.sideDoc = null;
  view.sideEdits = [];
  view.sideActsAt = newestAt(shared(SIDE_ACTS));
  const writes = queued().filter((a) => Number.isFinite(a?.at) && WRITE_ONLY.has(a.act)).sort((x, y) => x.at - y.at);
  cx.spawn(async (acx) => {
    try { view.sideDoc = await readSideRecords(); } catch (e) {
      console.log(`patchbay: side: records not read: ${e?.message ?? e}`);
      view.sideDoc = parseSideRecords("");
    }
    view.sideBase = view.sideDoc;
    view.setBranches(view.sideBranches());
    for (const a of writes) takeAct(view, a, acx ?? cx);
  });
}

async function drain(view, writing) {
  try {
    while (view.sideEdits.length && writing.held()) {
      writing.longer(WRITE_HELD_MS);
      const { edit, done } = view.sideEdits[0];
      const r = await saveSideRecords(edit).catch((e) => ({ ok: false, error: e?.message ?? e }));
      if (!writing.held()) return;
      view.sideEdits.shift();
      if (r.ok) view.sideBase = parseSideRecords(r.text ?? "");
      else console.log(`patchbay: side: records not saved: ${r.error}`);
      view.sideDoc = view.sideEdits.reduce((d, x) => x.edit(d), view.sideBase);
      done?.(r.ok);
      view.setBranches(view.sideBranches());
    }
  } finally { writing.free(); }
}

function drainSoon(view, cx) {
  const writing = view.sideEdits?.length ? hold(view, "write side records", WRITE_HELD_MS) : null;
  if (writing) cx.spawn(() => drain(view, writing));
}

function sideEdit(view, edit, cx, done = null) {
  view.sideBase ??= view.sideDoc;
  view.sideDoc = edit(view.sideDoc);
  (view.sideEdits ??= []).push({ edit, done });
  view.setBranches(view.sideBranches());
  drainSoon(view, cx);
}

function restart(view, a, cx, quote) {
  if (view.sideStarting?.has(a.tab) || !view.sideBranches()[a.tab]) return;
  view.startBranch(a.tab, { quote, row: view.focusedRow(a.tab) }, cx);
}

function replyAct(view, a, cx) {
  const row = view.replyRow(a);
  if (row && !view.sideStarting?.has(a.tab)) view.startBranch(a.tab, { quote: quoteCut(a.quote), row }, cx);
}

function openAct(view, a, cx) {
  const e = view.sideBranches()[a.tab];
  if (!e || view.sideStarting?.has(a.tab)) return;
  const record = view.sideDoc.branches.find((b) => b.id === a.id);
  if (!record || record.parent !== e.parent || view.sideBusy(a.tab).has(record.id)) return;
  if (e.id === record.id && e.addr) return;
  view.openBranch(a.tab, record, cx);
}

function removeAct(view, a, cx) {
  const id = str(a.id);
  if (!id || view.sideBusy(a.tab).has(id) || view.sideOpening?.get(a.tab) === id) return;
  sideEdit(view, (d) => removeRecord(d, id), cx);
  const e = view.sideBranches()[a.tab];
  if (e?.id !== id) return;
  if (rowsFor(view.sideDoc, e.parent, new Set()).length) view.holdSide(a.tab);
  else view.startBranch(a.tab, { quote: "" }, cx);
}

function saidTab(branches, a) {
  if (branches[a.tab]?.id === a.id) return a.tab;
  return Object.keys(branches).find((k) => branches[k]?.id === a.id) ?? null;
}

function notSaved(view, id) {
  (view.sideRetryAt ??= new Map()).set(id, Date.now());
  if ((view.sideNotSaved ??= new Set()).has(id)) return;
  view.sideNotSaved.add(id);
  notify({ title: t(view.config?.language, "side.notSaved"), level: "error" });
}

function written(view, id, ok) {
  view.sideSaving?.delete(id);
  if (!ok) { notSaved(view, id); return; }
  const branches = view.sideBranches(), tab = Object.keys(branches).find((k) => branches[k]?.id === id);
  if (!tab) return;
  const { pending: _done, ...rest } = branches[tab];
  view.setBranches({ ...branches, [tab]: { ...rest, saved: true } });
}

function saveEntry(view, tab, e, { text, cut, conv }, cx) {
  const title = titleOf(e.quote, text);
  view.setBranches({ ...view.sideBranches(), [tab]: { ...e, conv, title, pending: { text, cut } } });
  if (view.sideSaving?.has(e.id)) return;
  (view.sideSaving ??= new HeldSet(SAVE_HELD_MS)).add(e.id);
  const record = { id: e.id, conv, parent: e.parent, agent: e.agent, title, quote: e.quote, createdAt: e.startedAt, cutAt: cut, usedAt: Date.now() };
  sideEdit(view, (d) => addRecord(d, record), cx, (ok) => written(view, e.id, ok));
}

const retryDue = (view, e, now) => e?.id && !e.saved && e.pending && str(e.conv) && !view.sideSaving?.has(e.id)
  && now - (view.sideRetryAt?.get(e.id) ?? 0) >= SAVE_RETRY;

export function retrySaves(view, cx) {
  drainSoon(view, cx);
  if (!view.sideDoc || view.sideEdits?.length) return null;
  const now = Date.now(), branches = view.sideBranches(), due = Object.entries(branches).filter(([, e]) => retryDue(view, e, now));
  for (const [tab, e] of due) saveEntry(view, tab, e, { ...e.pending, conv: e.conv }, cx);
  return due.length ? null : branches;
}

function saidAct(view, a, cx) {
  const id = str(a.id);
  if (!id) return;
  const branches = view.sideBranches(), tab = saidTab(branches, a), e = tab ? branches[tab] : null;
  if (!e || e.saved) { sideEdit(view, (d) => touchRecord(d, id, Date.now()), cx); return; }
  const text = e.pending?.text ?? String(a.text ?? "");
  const cut = e.pending?.cut ?? (Number.isFinite(a.cut) ? a.cut : e.startedAt);
  const conv = str(e.conv) ?? (a.conv === e.parent ? null : str(a.conv));
  if (!conv) { view.setBranches({ ...branches, [tab]: { ...e, pending: { text, cut } } }); return; }
  saveEntry(view, tab, e, { text, cut, conv }, cx);
}

function convAct(view, a, cx) {
  const id = str(a.id), conv = str(a.conv);
  const branches = view.sideBranches(), tab = id && conv ? saidTab(branches, a) : null, e = tab ? branches[tab] : null;
  if (!e || str(e.conv) || e.saved || conv === e.parent) return;
  if (e.pending) saveEntry(view, tab, e, { ...e.pending, conv }, cx);
  else view.setBranches({ ...branches, [tab]: { ...e, conv } });
}

const ACTS = new Map([
  ["close", (view, a) => view.hideSide(a.tab)],
  ["new", (view, a, cx) => restart(view, a, cx, "")],
  ["reply", replyAct],
  ["open", openAct],
  ["remove", removeAct],
  ["said", saidAct],
  ["conv", convAct],
]);

function takeAct(view, a, cx) {
  const take = ACTS.get(a.act);
  if (!take || (Date.now() - a.at > LATE && !WRITE_ONLY.has(a.act))) return;
  if (typeof a.tab === "string") take(view, a, cx);
}

export function takeActs(view, cx) {
  if (!view.sideDoc) return;
  const last = view.sideActsAt ?? 0;
  const fresh = queued().filter((a) => Number.isFinite(a?.at) && a.at > last).sort((x, y) => x.at - y.at);
  for (const a of fresh) {
    view.sideActsAt = a.at;
    takeAct(view, a, cx);
  }
}
