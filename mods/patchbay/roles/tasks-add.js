import { InputState } from "gpui-base";
import { repoIndex } from "../lib/tasks.js";
import { epicMark } from "../lib/epic.js";
import { epicTitle, listKey, parseEpicRef, withEpicName, withEpics } from "../lib/epic-ref.js";
import { t } from "../lib/i18n.js";
import { configOf, fetchEpicList, saveConfig } from "../io.js";

const LIST_FAILED = "failed";
const samePoint = (a, b) => a != null && b != null && a.x === b.x && a.y === b.y;
const pinsOf = (raw) => configOf(raw)?.trackers?.epics ?? [];
const pinned = (view) => view.config?.trackers?.epics ?? [];

function addField(view, lang) {
  const input = InputState.new({ placeholder: t(lang, "epic.add.ph") });
  input.on("change", (_e, cx) => { if (view.tw.add.bad) view.tw.add.bad = false; cx.notify(); });
  input.on("submit", (_e, cx) => view.tasksAddEnter(cx));
  input.on("focus", (_e, cx) => { view.tw.add.focused = true; cx.notify(); });
  input.on("blur", (_e, cx) => { view.tw.add.focused = false; cx.notify(); });
  return input;
}

function hueCtx(view) {
  const snap = view.tw.snap, config = view.config;
  return { mrs: snap?.mrs ?? [], sessions: view.tasksSessions(), config, index: repoIndex(config, snap?.remotes?.map ?? {}) };
}

function askList(view, cx) {
  const add = view.tw.add;
  const gen = ++add.gen;
  Object.assign(add, { loading: true, error: null, items: [] });
  cx.spawn(async (cx) => {
    let r;
    try { r = await (view.tasksEpicListFn ?? fetchEpicList)(view.config, { sleep: (ms) => cx.sleep(ms) }); } catch { r = { items: [], error: LIST_FAILED }; }
    if (gen !== add.gen || !add.open) return;
    Object.assign(add, { loading: false, items: r?.items ?? [], error: r?.error ?? null });
    cx.notify();
  });
}

export const tasksAddMethods = {
  initTasksAdd(lang) {
    this.tw.add = { open: false, gen: 0, items: [], loading: false, error: null, bad: false, focused: false, outAt: null, skip: false };
    this.tw.add.input = addField(this, lang);
  },

  tasksAddModel() {
    const add = this.tw.add;
    if (!add.open) return null;
    const ctx = this.config ? hueCtx(this) : null;
    const items = add.items.map((i) => ({ ...i, key: listKey(i.ref), title: epicTitle(i.title), ...(ctx ? epicMark(i.ref, ctx) : { hue: null }) }));
    return { open: true, items, pinned: pinned(this), loading: add.loading, error: add.error, bad: add.bad, input: add.input, focused: add.focused };
  },

  tasksAddOpen(cx) {
    const add = this.tw.add;
    Object.assign(add, { open: true, bad: false });
    add.input.set_value("");
    add.input.focus();
    askList(this, cx);
    cx.notify();
  },

  tasksAddClose(cx) {
    const add = this.tw.add;
    if (!add.open) return false;
    Object.assign(add, { open: false, bad: false, loading: false });
    add.gen++;
    this.tw.find.focus();
    cx.notify();
    return true;
  },

  async tasksSaveTrackers(edit, cx) {
    let r;
    try { r = await saveConfig(edit); } catch (e) { r = { ok: false, error: String(e?.message ?? e) }; }
    if (!r.ok) {
      this.tw.add.error = r.error ?? LIST_FAILED;
      cx.notify();
      return false;
    }
    await this.tw.readConfig?.(cx);
    return true;
  },

  async tasksPins(change, cx, alsoEdit = (raw) => raw) {
    if (await this.tasksSaveTrackers((raw) => alsoEdit(withEpics(raw, change(pinsOf(raw)))), cx)) this.tasksRefresh(cx);
  },

  async tasksAddShow(ref, cx) {
    if (!pinned(this).includes(ref)) await this.tasksPins((list) => (list.includes(ref) ? list : [...list, ref]), cx);
    if (!pinned(this).includes(ref)) return;
    this.tw.tab = ref;
    this.tasksTabShown();
    this.tasksAddClose(cx);
    cx.notify();
  },

  tasksAddEnter(cx) {
    const ref = parseEpicRef(this.tw.add.input.value())?.ref;
    if (!ref) {
      this.tw.add.bad = true;
      cx.notify();
      return;
    }
    this.tw.add.input.set_value("");
    cx.spawn((cx) => this.tasksAddShow(ref, cx));
  },

  tasksAddHandlers() {
    const tw = this.tw, add = tw.add;
    return {
      add: (cx) => {
        if (add.skip) { add.skip = false; return; }
        if (!this.tasksAddClose(cx)) this.tasksAddOpen(cx);
      },
      addPress: (e) => {
        add.skip = !add.open && samePoint(e?.position, add.outAt);
        add.outAt = null;
      },
      addOut: (e, cx) => { add.outAt = e?.position ?? null; this.tasksAddClose(cx); },
      addPick: (ref, cx) => cx.spawn((cx) => this.tasksAddShow(ref, cx)),
      closeTab: (ref, cx) => {
        if (tw.tab === ref) tw.tab = "board";
        this.tasksTabShown();
        if (tw.tabOver === ref) tw.tabOver = null;
        cx.notify();
        cx.spawn((cx) => this.tasksPins((list) => list.filter((r) => r !== ref), cx, (raw) => withEpicName(raw, ref, null)));
      },
    };
  },
};
