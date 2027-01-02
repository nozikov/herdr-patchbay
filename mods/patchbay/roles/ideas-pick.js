import { InputState } from "gpui-base";
import { ideaGroups } from "../lib/ideas.js";
import { projectChoices, filterChoices } from "../lib/new-session.js";
import { moveSel } from "../lib/jump.js";
import { t } from "../lib/i18n.js";

function between(ids, a, b) {
  const from = Math.max(0, ids.indexOf(a)), to = Math.max(0, ids.indexOf(b));
  return ids.slice(Math.min(from, to), Math.max(from, to) + 1);
}

export const ideasPickMethods = {
  ideaIdsShown() {
    return ideaGroups(this.iw.shown).order.map((r) => r.id);
  },

  ideaMark(id, cx) {
    const iw = this.iw;
    if (!this.ideaLeave(cx)) return;
    this.ideaPicking(false, cx);
    iw.marks = iw.marks.includes(id) ? iw.marks.filter((x) => x !== id) : [...iw.marks, id];
    iw.anchor = null;
    iw.sel = id;
    cx.notify();
  },

  ideaMarkTo(id, cx) {
    const iw = this.iw, ids = this.ideaIdsShown();
    if (iw.editing || iw.picking || !ids.includes(id)) return;
    if (!ids.includes(iw.anchor)) {
      iw.anchor = this.ideaCurrent()?.id ?? id;
      iw.marksBefore = iw.marks;
    }
    iw.marks = [...new Set([...iw.marksBefore, ...between(ids, iw.anchor, id)])];
    this.ideaChoose(id);
    cx.notify();
  },

  ideaMarkMove(delta, cx) {
    const ids = this.ideaIdsShown();
    if (!ids.length) return;
    this.ideaMarkTo(ids[moveSel(Math.max(0, ids.indexOf(this.ideaCurrent()?.id)), delta, ids.length)], cx);
  },

  ideaMarkAll(cx) {
    const iw = this.iw;
    if (this.ideaTyped() || iw.picking || iw.editing) { this.ideaFieldSelect(); return; }
    iw.marks = [...new Set([...iw.marks, ...this.ideaIdsShown()])];
    iw.anchor = null;
    cx.notify();
  },

  ideaUnmark(cx) {
    this.ideaPicking(false, cx);
    this.iw.marks = [];
    this.iw.anchor = null;
    cx.notify();
  },

  ideaClick(id, modifiers, cx) {
    const iw = this.iw;
    if (modifiers.shift) { this.ideaMarkTo(id, cx); return; }
    if (modifiers.platform || iw.marks.length) { this.ideaMark(id, cx); return; }
    if (iw.sel !== id) {
      if (!this.ideaLeave(cx)) return;
      this.ideaPicking(false, cx);
    }
    this.ideaChoose(id);
    cx.notify();
  },

  ideaPicking(on, cx, row = null) {
    const iw = this.iw;
    if (!on) {
      if (!iw.picking) return;
      iw.picking.find.release?.();
      iw.picking = null;
      this.ideaFocusBack();
      cx.notify();
      return;
    }
    const ids = iw.marks.length ? iw.marks : [row?.id].filter(Boolean);
    if (iw.done || !ids.length || !this.ideaLeave(cx)) return;
    const find = InputState.new({ placeholder: t(iw.lang, "new.find.ph") });
    find.on("submit", (_e, cx) => this.ideaMoveFound(cx));
    find.on("change", (_e, cx) => cx.notify());
    iw.picking = { find, ids };
    if (!iw.marks.length) this.ideaChoose(row.id);
    find.focus();
    cx.notify();
  },

  ideaChoices() {
    return filterChoices(projectChoices(this.config), this.iw.picking?.find.value() ?? "");
  },

  ideaMoveFound(cx) {
    const first = this.ideaChoices()[0]?.projects[0];
    if (first) this.ideaMove(first.id, cx);
  },

  ideaMove(projectId, cx) {
    const iw = this.iw, wanted = iw.picking?.ids;
    if (!wanted) return;
    this.ideaPicking(false, cx);
    const ids = this.ideasKnown().filter((i) => wanted.includes(i.id) && i.projectId !== projectId).map((i) => i.id);
    this.ideaUnmark(cx);
    if (!ids.length) return;
    this.sendIdeaAct({ id: ids[0], ids, action: "project", projectId }, cx);
    this.ideaPatch(ids, { projectId });
    this.ideaSettle();
    cx.notify();
  },
};
