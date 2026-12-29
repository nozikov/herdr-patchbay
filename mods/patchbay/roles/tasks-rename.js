import { InputState } from "gpui-base";
import { ownName, withEpicName } from "../lib/epic-ref.js";
import { holdRenameFocus } from "./rename-drag.js";

function renameField(view, ed) {
  ed.state.on("submit", (_e, cx) => { if (view.tw.rename === ed) view.tasksRenameSave(cx); });
  ed.state.on("focus", () => { ed.focused = true; });
  ed.state.on("blur", (_e, cx) => { if (view.tw.rename === ed && ed.focused) view.tasksRenameEnd(cx, false); });
}

export const tasksRenameMethods = {
  tasksRenameStart(ref, cx) {
    const names = this.tasksTabNames(ref);
    if (!names) return;
    this.tasksRenameEnd(cx, false);
    const value = names.own ?? names.auto;
    const ed = { ref, value, auto: names.auto, own: names.own, focused: false, state: InputState.new({ value }) };
    renameField(this, ed);
    this.tw.rename = ed;
    holdRenameFocus(ed, { live: () => this.tw.rename === ed, end: (cx) => this.tasksRenameEnd(cx, true) }, cx);
    cx.notify();
  },

  tasksRenameSave(cx) {
    const ed = this.tw.rename;
    if (!ed) return;
    const name = ownName(ed.state.value(), ed.auto);
    this.tasksRenameEnd(cx, true);
    if (name === ed.own) return;
    cx.spawn(async (cx) => {
      await this.tasksSaveTrackers((raw) => withEpicName(raw, ed.ref, name), cx);
      cx.notify();
    });
  },

  tasksRenameEnd(cx, refocus) {
    const ed = this.tw.rename;
    if (!ed) return false;
    this.tw.rename = null;
    cx.timer.after(0, () => ed.state.release());
    if (refocus) this.tw.find.focus();
    cx.notify();
    return true;
  },
};
