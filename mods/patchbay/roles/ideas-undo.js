import { removedSince, UNDO_MS } from "../lib/ideas-removed.js";
import { readRemoved } from "../io.js";

const ACT_LOST_MS = 5000;

export const ideasUndoMethods = {
  async ideasRemovedRead(cx) {
    const fresh = removedSince(await readRemoved(), Date.now(), UNDO_MS);
    if (!fresh.length || this.iw.removed) return;
    this.ideaOfferBack(fresh.map((r) => r.idea), Math.max(...fresh.map((r) => r.removedAt)), cx);
  },

  ideaOfferBack(items, at, cx) {
    this.iw.removed = { items, at };
    cx.timer.after(Math.max(0, at + UNDO_MS - Date.now()), (cx) => cx.notify());
    cx.notify();
  },

  ideasRemovedNow() {
    const { removed } = this.iw;
    return removed && Date.now() - removed.at < UNDO_MS ? removed.items : [];
  },

  ideaRemove(row, cx) {
    const iw = this.iw, ids = (row ? [row.id] : iw.marks).filter((id) => !iw.gone.has(id));
    if (iw.done || !ids.length || !this.ideaLeave(cx)) return;
    this.ideaPicking(false, cx);
    const going = this.ideasKnown().filter((i) => ids.includes(i.id)), now = Date.now();
    const order = this.ideaIdsShown(), at = order.indexOf(this.ideaCurrent()?.id);
    const left = order.filter((id) => !ids.includes(id));
    const next = order.slice(Math.max(0, at)).find((id) => !ids.includes(id)) ?? left.at(-1) ?? null;
    for (const id of ids) iw.gone.set(id, now);
    iw.marks = iw.marks.filter((id) => !ids.includes(id));
    iw.anchor = null;
    const offered = this.ideasRemovedNow().filter((i) => !ids.includes(i.id));
    this.ideaOfferBack([...going, ...offered], now, cx);
    this.sendIdeaAct({ id: ids[0], ids, action: "delete", offered: offered.map((i) => i.id) }, cx);
    iw.shown = this.ideaRowsNow();
    this.ideaChoose(next);
    cx.notify();
  },

  ideaRestore(cx) {
    const iw = this.iw, items = this.ideasRemovedNow();
    if (iw.done || !items.length) return;
    const ids = items.map((i) => i.id);
    for (const id of ids) iw.gone.delete(id);
    iw.pending = [...items, ...iw.pending.filter((i) => !ids.includes(i.id))];
    iw.removed = null;
    iw.restoring = { items, at: Date.now() };
    this.sendIdeaAct({ id: ids[0], ids, action: "restore", items }, cx);
    this.ideaFocusBack();
    this.ideaSettle();
    cx.notify();
  },

  ideaActsCheck(cx) {
    const iw = this.iw, now = Date.now(), onDisk = (id) => iw.ideas.some((i) => i.id === id);
    const back = [...iw.gone].filter(([id, at]) => now - at > ACT_LOST_MS && onDisk(id));
    for (const [id] of back) iw.gone.delete(id);
    if (back.length) cx.notify();
    if (!iw.restoring || now - iw.restoring.at < ACT_LOST_MS) return;
    const lost = iw.restoring.items.filter((i) => !onDisk(i.id));
    iw.restoring = null;
    if (!lost.length) return;
    iw.pending = iw.pending.filter((i) => !lost.includes(i));
    this.ideaOfferBack(lost, now, cx);
  },
};
