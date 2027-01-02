import { InputState, ScrollHandle, TextareaState } from "gpui-base";
import { props, setShared, settings, shared, closeOverlay } from "herdr";
import { showTab } from "./open-tab.js";
import { ideaRows, ideaGroups, ideaChildIndex, IDEA_LIMITS } from "../lib/ideas.js";
import { projectChoices, filterChoices } from "../lib/new-session.js";
import { moveSel, staleBoot } from "../lib/jump.js";
import { signalAt } from "../lib/settings.js";
import { t } from "../lib/i18n.js";
import { ideasView, listMaxOf } from "../ui/ideas.js";
import { readIdeas, writeIdeaRequest, newIdeaId, IDEAS, IDEAS_WORK } from "../io.js";
import { tok, CMD_TICK, LATE, IDEAS_ACT, TEXT_FIELD_CONTEXTS } from "./shared.js";
import { focusWhenShown } from "./focus.js";

const DESCRIPTION_ROWS = { min: 3, max: 10 };

let ideasBound = false;

function bindIdeaKeys(cx) {
  if (ideasBound) return;
  try {
    const ctx = TEXT_FIELD_CONTEXTS.map((c) => `pb_idea_edit > ${c}`);
    cx.bind_keys([...ctx.map((context) => ({ keystroke: "escape", action: "pb_idea_edit_cancel", context })),
      ...ctx.map((context) => ({ keystroke: "enter", action: "pb_idea_edit_save", context }))]);
    ideasBound = true;
  } catch {}
}

function ideaState(p) {
  return { lang: p.lang ?? "en", dark: p.dark !== false, density: p.density, projectId: p.projectId ?? null,
    session: p.session ?? null, ideas: [], pending: [], writing: new Map(), shown: [], sel: null,
    want: typeof p.idea === "string" && p.idea ? p.idea : null, editId: null, gone: new Set(), acts: [], done: false,
    work: {}, workKey: "{}", editing: false, note: null, picks: 0, picking: null,
    at: shared(IDEAS)?.at ?? null, scroll: ScrollHandle.new(),
    input: InputState.new({ placeholder: t(p.lang ?? "en", "ideas.placeholder") }) };
}

export const ideasWindowMethods = {
  initIdeasWindow(cx) {
    const p = props() ?? {};
    const iw = this.iw = ideaState(p);
    this.config = null;
    iw.input.on("submit", (e, cx) => this.ideasSubmit(e, cx));
    iw.input.on("focus", (_e, cx) => this.ideaEdit(false, cx));
    bindIdeaKeys(cx);
    focusWhenShown(cx, () => (iw.editing ? null : iw.input));
    const readConfig = this.followConfig(cx, (cx) => cx.notify());
    const read = async (cx) => {
      try { iw.ideas = (await readIdeas()).ideas; } catch {}
      iw.pending = iw.pending.filter((n) => !iw.ideas.some((i) => i.id === n.id));
      if (iw.editing && !this.ideasKnown().some((i) => i.id === iw.editId)) this.ideaEdit(false, cx);
      this.ideaLand();
      cx.notify();
    };
    cx.spawn(async (cx) => { await readConfig(cx); await read(cx); });
    this.ideasWorkRead(cx);
    cx.timer.every(CMD_TICK, (cx) => {
      this.ideasWorkRead(cx);
      const at = shared(IDEAS)?.at ?? null;
      if (at === iw.at) return;
      iw.at = at;
      cx.spawn(read);
    });
  },

  ideaLand() {
    const iw = this.iw, id = iw.want;
    iw.want = null;
    if (!id || !this.ideaRowsNow().some((r) => r.id === id)) return;
    this.ideaChoose(id);
  },

  ideaRowsNow() {
    const iw = this.iw;
    return ideaRows(this.ideasKnown().filter((i) => !iw.gone.has(i.id)), this.config, iw.work);
  },

  ideaChoose(id) {
    const iw = this.iw, groups = ideaGroups(this.ideaRowsNow());
    iw.sel = id; iw.picks++;
    const at = groups.order.findIndex((r) => r.id === id);
    if (at >= 0) iw.scroll.scroll_to_item(ideaChildIndex(groups, at));
  },

  ideasWorkRead(cx) {
    const iw = this.iw, v = shared(IDEAS_WORK);
    const work = staleBoot(v, props()?.boot ?? 0) || !v.work || typeof v.work !== "object" ? {} : v.work;
    const key = JSON.stringify(work);
    if (key === iw.workKey) return;
    iw.work = work; iw.workKey = key;
    cx.notify();
  },

  ideasSubmit(e, cx) {
    const iw = this.iw;
    if (iw.editing) return;
    const title = iw.input.value().trim();
    if (e?.secondary) { if (!title) this.ideaAct(this.ideaCurrent(), "issue", cx); return; }
    if (!title) { const row = this.ideaCurrent(); if (row?.work) this.ideaGo(row); else this.ideaAct(row, "start", cx); return; }
    iw.input.set_value("");
    const idea = { id: newIdeaId(), title: title.slice(0, IDEA_LIMITS.title).trim(), body: "", projectId: iw.projectId,
      session: iw.session, at: Date.now() };
    iw.pending = [idea, ...iw.pending];
    this.ideaChoose(idea.id);
    cx.notify();
    const req = { title, body: "", cwd: null, session: iw.session, terminal: null, at: idea.at, projectId: iw.projectId };
    let written;
    iw.writing.set(idea.id, new Promise((r) => { written = r; }));
    cx.spawn(async (cx) => {
      const ok = await this.ideaRequest(idea, req, cx);
      iw.writing.delete(idea.id);
      written(ok);
    }, { owner: null });
  },

  async ideaRequest(idea, req, cx) {
    if (await writeIdeaRequest(req, idea.id)) return true;
    const iw = this.iw;
    iw.pending = iw.pending.filter((p) => p !== idea);
    try {
      if (!iw.input.value()) iw.input.set_value(req.title);
      cx.notify();
    } catch {}
    return false;
  },

  ideasKnown() {
    return [...this.iw.pending, ...this.iw.ideas];
  },

  ideaCurrent() {
    const rows = ideaGroups(this.iw.shown).order;
    return rows.find((r) => r.id === this.iw.sel) ?? rows[0] ?? null;
  },

  ideaAct(row, action, cx) {
    const iw = this.iw;
    if (iw.done || !row || (action === "issue" && (!row.projectId || row.work))) return;
    if (action === "delete") this.ideaEdit(false, cx);
    this.sendIdeaAct({ id: row.id, action }, cx);
    if (action !== "delete") {
      iw.done = true;
      closeOverlay(props().overlay);
      return;
    }
    const was = this.ideaCurrent()?.id === row.id;
    const i = ideaGroups(iw.shown).order.findIndex((r) => r.id === row.id);
    iw.gone.add(row.id);
    iw.shown = iw.shown.filter((r) => r.id !== row.id);
    const order = ideaGroups(iw.shown).order;
    if (was) this.ideaChoose(order[Math.min(i, order.length - 1)]?.id ?? null);
    cx.notify();
  },

  sendIdeaAct(a, cx) {
    const writing = this.iw.writing.get(a.id);
    if (!writing) { this.postIdeaAct(a); return; }
    cx.spawn(async () => { if (await writing) this.postIdeaAct(a); }, { owner: null });
  },

  postIdeaAct(a) {
    const iw = this.iw, now = Date.now();
    const act = { ...a, at: signalAt(shared(IDEAS_ACT)?.at, now) };
    const earlier = iw.acts.filter((x) => now - x.at <= LATE);
    iw.acts = [...earlier, act];
    setShared(IDEAS_ACT, { ...act, earlier });
  },

  ideaGo(row) {
    if (this.iw.done || !row?.work?.tab) return;
    this.iw.done = true;
    showTab(row.work.tab);
    closeOverlay(props().overlay);
  },

  ideaEdit(on, cx, row = null) {
    const iw = this.iw;
    if (!on) {
      if (!iw.editing) return;
      iw.editing = false; iw.editId = null; iw.note?.release?.(); iw.note = null;
      iw.input.focus();
      cx.notify();
      return;
    }
    if (iw.editing || !row) return;
    iw.note = TextareaState.new({ placeholder: t(iw.lang, "ideas.describe"), value: row.body });
    iw.note.set_auto_grow(DESCRIPTION_ROWS.min, DESCRIPTION_ROWS.max);
    iw.note.on("submit", (e, cx) => { if (!e?.shift) this.ideaSave(null, cx); });
    iw.editing = true; iw.editId = row.id;
    this.ideaChoose(row.id);
    iw.note.focus();
    cx.notify();
  },

  ideaSave(_row, cx) {
    const iw = this.iw, id = iw.editId;
    if (iw.done || !iw.editing || !id) return;
    const body = iw.note.value();
    this.sendIdeaAct({ id, action: "describe", body }, cx);
    iw.ideas = iw.ideas.map((x) => (x.id === id ? { ...x, body: body.trim() } : x));
    this.ideaEdit(false, cx);
  },

  ideaPicking(on, cx, row = null) {
    const iw = this.iw;
    if (!on) {
      if (!iw.picking) return;
      iw.picking = null;
      iw.input.focus();
      cx.notify();
      return;
    }
    if (iw.done || !row) return;
    this.ideaEdit(false, cx);
    const find = InputState.new({ placeholder: t(iw.lang, "new.find.ph") });
    find.on("submit", (_e, cx) => this.ideaMoveFound(cx));
    find.on("change", (_e, cx) => cx.notify());
    iw.picking = { find, id: row.id };
    this.ideaChoose(row.id);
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
    const iw = this.iw, id = iw.picking?.id;
    if (!id) return;
    const idea = this.ideasKnown().find((i) => i.id === id);
    this.ideaPicking(false, cx);
    if (!idea || idea.projectId === projectId) return;
    this.sendIdeaAct({ id, action: "project", projectId }, cx);
    iw.ideas = iw.ideas.map((x) => (x.id === id ? { ...x, projectId } : x));
    const pending = iw.pending.find((x) => x.id === id);
    if (pending) pending.projectId = projectId;
    cx.notify();
  },

  moveIdeas(delta, cx) {
    const rows = ideaGroups(this.iw.shown).order;
    if (!rows.length) return;
    this.ideaEdit(false, cx);
    const at = Math.max(0, rows.findIndex((r) => r.id === this.iw.sel));
    this.ideaChoose(rows[moveSel(at, delta, rows.length)].id);
    cx.notify();
  },

  renderIdeas() {
    const iw = this.iw;
    const tk = tok(iw.dark, iw.density);
    iw.shown = this.ideaRowsNow();
    const current = this.ideaCurrent();
    const picking = iw.picking && current?.id === iw.picking.id ? { find: iw.picking.find, choices: this.ideaChoices() } : null;
    return ideasView({ lang: iw.lang, now: Date.now(), rows: iw.shown },
      { input: iw.input, scroll: iw.scroll, listMax: listMaxOf(globalThis.window?.viewport_size?.()?.height, settings()?.zoom, tk.size), current, editing: iw.editing && current?.id === iw.editId, note: iw.note, picking },
      tk, (k, p) => t(iw.lang, k, p), {
        go: (row) => this.ideaGo(row),
        edit: (row, cx) => this.ideaEdit(true, cx, row),
        save: (row, cx) => this.ideaSave(row, cx),
        cancel: (cx) => this.ideaEdit(false, cx),
        start: (row, cx) => this.ideaAct(row, "start", cx),
        issue: (row, cx) => this.ideaAct(row, "issue", cx),
        remove: (row, cx) => this.ideaAct(row, "delete", cx),
        select: (id, cx) => { if (iw.sel !== id) { this.ideaEdit(false, cx); this.ideaPicking(false, cx); } this.ideaChoose(id); cx.notify(); },
        toggleProject: (row, cx) => (iw.picking ? this.ideaPicking(false, cx) : this.ideaPicking(true, cx, row)),
        closeProject: (cx) => this.ideaPicking(false, cx),
        pickProject: (id, cx) => this.ideaMove(id, cx),
        toggleList: () => {},
        move: (d, cx) => this.moveIdeas(d, cx),
        close: () => closeOverlay(props().overlay),
      });
  },
};
