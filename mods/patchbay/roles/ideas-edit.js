import { TextareaState } from "gpui-base";
import { t } from "../lib/i18n.js";

const DESCRIPTION_ROWS = { min: 3, max: 16 };

export const ideasEditMethods = {
  ideaEdit(on, cx, row = null) {
    const iw = this.iw;
    if (!on) {
      if (!iw.editing) return;
      iw.note?.release?.();
      Object.assign(iw, { editing: false, editId: null, note: null, lost: null });
      this.ideaFocusBack();
      this.ideaSettle();
      cx.notify();
      return;
    }
    if (iw.editing || !row) return;
    iw.note = TextareaState.new({ placeholder: t(iw.lang, "ideas.describe"), value: row.body });
    iw.note.set_auto_grow(DESCRIPTION_ROWS.min, DESCRIPTION_ROWS.max);
    iw.note.on("submit", (e, cx) => { if (!e?.shift) this.ideaSave(null, cx); });
    Object.assign(iw, { editing: true, editId: row.id, noteWas: row.body });
    this.ideaChoose(row.id);
    iw.note.focus();
    cx.notify();
  },

  ideaTextChanged() {
    const { editing, note, noteWas } = this.iw;
    return editing && note.value() !== noteWas;
  },

  ideaLeave(cx) {
    if (this.ideaTextChanged()) { this.ideaFocusBack(); return false; }
    this.ideaEdit(false, cx);
    return true;
  },

  ideaEdited() {
    const { editing, editId } = this.iw;
    return editing ? this.ideasKnown().find((i) => i.id === editId) ?? null : null;
  },

  ideaEditKept(edited, cx) {
    const iw = this.iw;
    if (!iw.editing) return;
    iw.lost = null;
    if (this.ideaEdited()) return;
    if (edited && this.ideaTextChanged()) iw.lost = edited;
    else this.ideaEdit(false, cx);
  },

  ideaSave(_row, cx) {
    const iw = this.iw, id = iw.editId, { lost } = iw;
    if (iw.done || !iw.editing || !id) return;
    const body = iw.note.value();
    if (lost) {
      const item = { ...lost, body: body.trim() };
      iw.pending = [item, ...iw.pending];
      iw.restoring = { items: [...(iw.restoring?.items ?? []), item], at: Date.now() };
      this.sendIdeaAct({ id, ids: [id], action: "restore", items: [item] }, cx);
    }
    this.sendIdeaAct({ id, action: "describe", body }, cx);
    this.ideaPatch([id], { body: body.trim() });
    this.ideaEdit(false, cx);
  },
};
