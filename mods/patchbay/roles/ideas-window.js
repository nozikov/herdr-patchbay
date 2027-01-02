import { InputState, ScrollHandle, TextareaState } from "gpui-base";
import { props, setShared, shared, closeOverlay } from "herdr";
import { showTab } from "./open-tab.js";
import { ideaRows, ideaGroups, ideaChildIndex, IDEA_LIMITS } from "../lib/ideas.js";
import { ALL, among, inPlace, projectOfPlace } from "../lib/ideas-places.js";
import { moveSel, staleBoot } from "../lib/jump.js";
import { signalAt } from "../lib/settings.js";
import { t } from "../lib/i18n.js";
import { IDEAS_KEYS, EDIT_KEYS } from "../ui/ideas-keys.js";
import { readIdeas, writeIdeaRequest, newIdeaId, IDEAS, IDEAS_WORK } from "../io.js";
import { CMD_TICK, LATE, IDEAS_ACT, TEXT_FIELD_CONTEXTS } from "./shared.js";
import { focusWhenShown } from "./focus.js";

const DESCRIPTION_ROWS = { min: 3, max: 16 };
const IN_LIST = [["escape", "pb_ideas_escape"], ["cmd-f", "pb_ideas_find"], ["cmd-p", "pb_ideas_project"], ["cmd-backspace", "pb_ideas_remove"], ["cmd-a", "pb_ideas_mark_all"],
  ["shift-up", "pb_ideas_mark_up"], ["shift-down", "pb_ideas_mark_down"], ["cmd-up", "pb_ideas_place_up"], ["cmd-down", "pb_ideas_place_down"]];
const IN_EDIT = [["escape", "pb_idea_edit_cancel"], ["enter", "pb_idea_edit_save"]];

let ideasBound = false;

const boundIn = (context, pairs) => TEXT_FIELD_CONTEXTS.flatMap((field) => pairs.map(([keystroke, action]) => ({ keystroke, action, context: `${context} > ${field}` })));

function bindIdeaKeys(cx) {
  if (ideasBound) return;
  try {
    cx.bind_keys([...boundIn(EDIT_KEYS, IN_EDIT), ...boundIn(IDEAS_KEYS, IN_LIST)]);
    ideasBound = true;
  } catch {}
}

function ideaState(p) {
  const lang = p.lang ?? "en";
  return { lang, dark: p.dark !== false, density: p.density, projectId: p.projectId ?? null,
    session: p.session ?? null, ideas: [], pending: [], writing: new Map(), shown: [], sel: null,
    want: typeof p.idea === "string" && p.idea ? p.idea : null, editId: null, gone: new Map(), acts: [], done: false,
    work: {}, workKey: "{}", editing: false, note: null, picks: 0, picking: null,
    place: ALL, by: "all", finding: false, placesOpen: false, marks: [], anchor: null, marksBefore: [], removed: null, restoring: null, width: null,
    at: shared(IDEAS)?.at ?? null, scroll: ScrollHandle.new(),
    input: InputState.new({ placeholder: t(lang, "ideas.placeholder") }), find: InputState.new({ placeholder: t(lang, "ideas.find") }) };
}

export const ideasWindowMethods = {
  initIdeasWindow(cx) {
    const p = props() ?? {};
    const iw = this.iw = ideaState(p);
    this.config = null;
    iw.input.on("submit", (e, cx) => this.ideasSubmit(e, cx));
    iw.input.on("focus", (_e, cx) => this.ideaFieldTaken(false, cx));
    iw.find.on("submit", (e, cx) => this.ideaOpen(e?.secondary === true, cx));
    iw.find.on("focus", (_e, cx) => this.ideaFieldTaken(true, cx));
    iw.input.on("change", (_e, cx) => this.ideaTypedIn(false, cx));
    iw.find.on("change", (_e, cx) => { this.ideaTypedIn(true, cx); this.ideasRefiltered(cx); });
    bindIdeaKeys(cx);
    focusWhenShown(cx, () => (iw.editing || iw.picking || iw.finding ? null : iw.input));
    const readConfig = this.followConfig(cx, (cx) => cx.notify());
    const read = (cx) => this.ideasRead(cx);
    cx.spawn(async (cx) => { await readConfig(cx); await read(cx); });
    cx.spawn(async (cx) => this.ideasRemovedRead(cx));
    this.ideasWorkRead(cx);
    cx.timer.every(CMD_TICK, (cx) => {
      this.ideasWorkRead(cx);
      this.ideaActsCheck(cx);
      this.ideaWidthRead(cx);
      const at = shared(IDEAS)?.at ?? null;
      if (at === iw.at) return;
      iw.at = at;
      cx.spawn(read);
    });
  },

  async ideasRead(cx) {
    const iw = this.iw, inView = this.ideaInView();
    try { iw.ideas = (await readIdeas()).ideas; } catch {}
    iw.pending = iw.pending.filter((n) => !iw.ideas.some((i) => i.id === n.id));
    const known = new Set(this.ideasKnown().map((i) => i.id));
    if (iw.editing && !known.has(iw.editId)) this.ideaEdit(false, cx);
    iw.marks = iw.marks.filter((id) => known.has(id) && !iw.gone.has(id));
    this.ideaLand();
    this.ideaSettle();
    if (inView) this.ideaShow();
    cx.notify();
  },

  ideaLand() {
    const iw = this.iw, id = iw.want;
    iw.want = null;
    if (!id || !this.ideasAll().some((r) => r.id === id)) return;
    this.ideaReveal(id);
    this.ideaChoose(id);
  },

  ideasAll() {
    const iw = this.iw;
    return ideaRows(this.ideasKnown().filter((i) => !iw.gone.has(i.id)), this.config, iw.work);
  },

  ideaRowsNow() {
    const iw = this.iw;
    return inPlace(among(this.ideasAll(), { query: iw.find.value(), by: iw.by }), iw.place, this.config, Date.now());
  },

  ideaChoose(id) {
    this.iw.sel = id;
    this.iw.picks++;
    this.ideaShow();
  },

  ideaShow() {
    const iw = this.iw, groups = ideaGroups(this.ideaRowsNow());
    const at = groups.order.findIndex((r) => r.id === iw.sel);
    if (at >= 0) iw.scroll.scroll_to_item(ideaChildIndex(groups, at));
  },

  ideaSettle() {
    const iw = this.iw, { order } = ideaGroups(this.ideaRowsNow());
    if (!order.some((r) => r.id === iw.sel)) iw.sel = order[0]?.id ?? null;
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
    if (!title) { this.ideaOpen(e?.secondary === true, cx); return; }
    if (e?.secondary) return;
    iw.input.set_value("");
    const projectId = projectOfPlace(this.config, iw.place)?.id ?? iw.projectId;
    const idea = { id: newIdeaId(), title: title.slice(0, IDEA_LIMITS.title).trim(), body: "", projectId,
      session: iw.session, at: Date.now() };
    iw.pending = [idea, ...iw.pending];
    this.ideaReveal(idea.id);
    this.ideaChoose(idea.id);
    cx.notify();
    const req = { title, body: "", cwd: null, session: iw.session, terminal: null, at: idea.at, projectId };
    let written;
    iw.writing.set(idea.id, new Promise((r) => { written = r; }));
    cx.spawn(async (cx) => {
      const ok = await this.ideaRequest(idea, req, cx);
      iw.writing.delete(idea.id);
      written(ok);
    }, { owner: null });
  },

  ideaOpen(asIssue, cx) {
    const row = this.ideaCurrent();
    if (this.iw.marks.length) return;
    if (asIssue) this.ideaAct(row, "issue", cx);
    else if (row?.work) this.ideaGo(row);
    else this.ideaAct(row, "start", cx);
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
    const { pending, ideas } = this.iw, ids = new Set(pending.map((i) => i.id));
    return [...pending, ...ideas.filter((i) => !ids.has(i.id))];
  },

  ideaCurrent() {
    const rows = ideaGroups(this.iw.shown).order;
    return rows.find((r) => r.id === this.iw.sel) ?? rows[0] ?? null;
  },

  ideaAct(row, action, cx) {
    const iw = this.iw;
    if (iw.done || !row || (action === "issue" && (!row.projectId || row.work))) return;
    this.sendIdeaAct({ id: row.id, action }, cx);
    iw.done = true;
    closeOverlay(props().overlay);
  },

  sendIdeaAct(a, cx) {
    const writing = (a.ids ?? [a.id]).map((id) => this.iw.writing.get(id)).filter(Boolean);
    if (!writing.length) { this.postIdeaAct(a); return; }
    cx.spawn(async () => {
      const written = await Promise.all(writing);
      if (a.ids || written.every(Boolean)) this.postIdeaAct(a);
    }, { owner: null });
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
      this.ideaFocusBack();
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
    this.ideaPatch([id], { body: body.trim() });
    this.ideaEdit(false, cx);
  },

  ideaPatch(ids, change) {
    const iw = this.iw, patched = (list) => list.map((x) => (ids.includes(x.id) ? { ...x, ...change } : x));
    iw.ideas = patched(iw.ideas);
    iw.pending = patched(iw.pending);
  },

  moveIdeas(delta, cx) {
    const rows = ideaGroups(this.iw.shown).order;
    if (!rows.length) return;
    this.ideaEdit(false, cx);
    this.iw.anchor = null;
    const at = Math.max(0, rows.findIndex((r) => r.id === this.iw.sel));
    this.ideaChoose(rows[moveSel(at, delta, rows.length)].id);
    cx.notify();
  },
};
