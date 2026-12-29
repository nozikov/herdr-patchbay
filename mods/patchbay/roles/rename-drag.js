import { InputState } from "gpui-base";
import { rename } from "../lib/store.js";
import { setWorld, dropOver, dropEdit } from "../lib/worlds.js";
import { setProject } from "../lib/worlds-projects.js";
import { saveConfig } from "../io.js";

export const DRAG_START_PX = 5;
export const DRAG_CLICK_MS = 250;
const FOCUS_AGAIN_MS = [120, 300];
const NO_KEYBOARD_GIVE_UP_MS = 600;

function renameTarget(view, kind, id) {
  const worlds = view.config?.worlds ?? [];
  if (kind === "world") return worlds.find((w) => w.id === id);
  if (kind === "project") return worlds.flatMap((w) => w.projects ?? []).find((p) => p.id === id);
  return view.listed().find((x) => x.id === id);
}

export function holdRenameFocus(ed, { live, end }, cx) {
  const focus = () => {
    if (!live() || ed.focused) return;
    ed.state.focus();
    ed.state.set_selected_range({ start: 0, end: ed.value.length });
  };
  focus();
  for (const ms of FOCUS_AGAIN_MS) cx.timer.after(ms, focus);
  cx.timer.after(NO_KEYBOARD_GIVE_UP_MS, (cx) => { if (live() && !ed.focused) end(cx); });
}

function worldOfProject(config, projectId) {
  return (config?.worlds ?? []).find((w) => w.projects?.some((p) => p.id === projectId))?.id;
}

export const renameDragMethods = {
  startRename(kind, id, cx) {
    const it = renameTarget(this, kind, id);
    if (!it) return;
    if (this.editing) this.endRename(cx);
    const value = it.name || it.id;
    const ed = { kind, id, value, focused: false, state: InputState.new({ value }) };
    ed.state.on("submit", (_e, cx) => { if (this.editing === ed) this.saveRename(cx); });
    ed.state.on("focus", () => { ed.focused = true; });
    ed.state.on("blur", (_e, cx) => { if (this.editing === ed && ed.focused) this.endRename(cx); });
    this.editing = ed;
    holdRenameFocus(ed, { live: () => this.editing === ed, end: (cx) => this.endRename(cx) }, cx);
    cx.notify();
  },

  saveRename(cx) {
    const ed = this.editing;
    if (!ed) return;
    const value = ed.state.value().trim();
    this.endRename(cx);
    if (!value || value === ed.value) return;
    if (ed.kind === "world" || ed.kind === "project") {
      const world = worldOfProject(this.config, ed.id);
      this.saveWorlds((raw) => (ed.kind === "world" ? setWorld(raw, ed.id, "name", value) : setProject(raw, world, ed.id, "name", value)), cx);
      return;
    }
    this.store = rename(this.store, ed.id, value);
    this.dirty = true;
    this.publish();
    cx.spawn(async () => this.flush());
  },

  saveWorlds(edit, cx) {
    cx.spawn(async () => { try { await saveConfig(edit); } catch { } });
  },

  dragPress(item, e) {
    this.drag = this.editing || !item?.id ? null : { ...item, x: e.position?.x ?? 0, y: e.position?.y ?? 0, on: false, over: null };
  },

  dragMove(target, e, cx) {
    const d = this.drag;
    if (!d) return;
    if (!d.on) {
      if (Math.hypot((e.position?.x ?? 0) - d.x, (e.position?.y ?? 0) - d.y) < DRAG_START_PX) return;
      d.on = true;
    }
    const over = dropOver(d, target, (e.local_position?.y ?? 0) < (e.bounds?.height ?? 0) / 2);
    if (JSON.stringify(over) === JSON.stringify(d.over) && d.shown) return;
    d.over = over;
    d.shown = true;
    cx.notify();
  },

  dragEnd(cx) {
    const d = this.drag;
    if (!d) return;
    this.drag = null;
    if (!d.on) return;
    this.dragAt = Date.now();
    const edit = dropEdit(this.config, d, d.over);
    if (edit) this.saveWorlds(edit, cx);
    cx.notify();
  },

  dragCancel(cx) {
    if (!this.drag) return;
    const on = this.drag.on;
    this.drag = null;
    if (on) cx.notify();
  },

  endRename(cx) {
    const ed = this.editing;
    if (!ed) return;
    this.editing = null;
    cx.timer.after(0, () => ed.state.release());
    cx.notify();
  },
};
