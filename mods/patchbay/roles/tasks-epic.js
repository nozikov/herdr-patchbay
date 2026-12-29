import { repoIndex } from "../lib/tasks.js";
import { buildEpic } from "../lib/epic.js";
import { parseEpicRef, tabName } from "../lib/epic-ref.js";
import { t } from "../lib/i18n.js";
import { openUrl } from "../io.js";
import { SESSIONS_TAB } from "../lib/parked.js";
import { markOf } from "../lib/world-mark.js";

const FIXED_TABS = new Set(["board", SESSIONS_TAB]);

export const browse = (card, cx) => cx.spawn(async () => { await openUrl(card.url); });

export function epicBuildCtx(view) {
  const tw = view.tw, snap = tw.snap, config = view.config;
  return snap && config ? { mrs: snap.mrs, sessions: view.tasksSessions(), config, index: repoIndex(config, snap.remotes.map), query: tw.find.value() } : null;
}

function epicsOf(view) {
  const tw = view.tw, snap = tw.snap, config = view.config;
  const refs = config?.trackers?.epics ?? [];
  if (!FIXED_TABS.has(tw.tab) && !refs.includes(tw.tab)) tw.tab = "board";
  if (!refs.length) return [];
  const ctx = epicBuildCtx(view);
  return refs.map((ref) => {
    const epic = ctx ? snap.epics?.[ref] : null;
    return { ref, key: parseEpicRef(ref)?.key ?? ref, own: config.trackers.epicNames?.[ref] ?? null, built: epic ? buildEpic(epic, ctx) : null };
  });
}

const autoName = (e) => (e.built ? tabName(e.built.title) : e.key);

const tabOf = (e, edit) => ({ id: e.ref, label: e.own ?? autoName(e), closable: true,
  ...(e.built ? { count: `${e.built.done}/${e.built.all}` } : {}), ...(edit ? { edit } : {}) });

function barOf(e) {
  if (!e) return null;
  const b = e.built;
  return b ? { kind: "epic", ...markOf(b), key: b.key, title: b.title, done: b.done, all: b.all, url: b.url }
    : { kind: "epic", hue: null, key: e.key, title: "", done: null, all: null, url: null };
}

function epicAct(view, row, cx) {
  if (row.action === "open" && row.session?.tab) view.pick({ id: row.session.id, tab: row.session.tab });
  else if (row.action === "review" && row.prUrl) browse({ url: row.prUrl }, cx);
  else if (row.action === "start") view.startFromCard(row.card, "start");
}

export const tasksEpicMethods = {
  tasksViewTabs(lang) {
    const tw = this.tw;
    const epics = epicsOf(this);
    const open = epics.find((e) => e.ref === tw.tab);
    return { tab: tw.tab, tabOver: tw.tabOver, add: this.tasksAddModel(), bar: barOf(open), epic: open?.built ?? null, doneOpen: tw.doneOpen.has(tw.tab),
      tabs: [{ id: "board", label: t(lang, "tasks.tab.board") }, { id: SESSIONS_TAB, label: t(lang, "tasks.tab.sessions") },
        ...epics.map((e) => tabOf(e, tw.rename?.ref === e.ref ? tw.rename.state : null))] };
  },

  tasksTabNames(ref) {
    const e = epicsOf(this).find((x) => x.ref === ref);
    return e ? { auto: autoName(e), own: e.own } : null;
  },

  tasksTabHandlers() {
    const tw = this.tw;
    return {
      tab: (id, cx) => {
        if (tw.rename && tw.rename.ref !== id) this.tasksRenameEnd(cx, false);
        const field = this.tasksFindField();
        tw.tab = id;
        this.tasksTabShown();
        if (this.tasksFindField() !== field) this.tasksFindField().focus();
        cx.notify();
      },
      tabRename: (id, cx) => this.tasksRenameStart(id, cx),
      tabOver: (id, on, cx) => { if (on) tw.tabOver = id; else if (tw.tabOver === id) tw.tabOver = null; cx.notify(); },
      ...this.tasksAddHandlers(),
      epicUrl: (cx) => {
        const url = barOf(epicsOf(this).find((e) => e.ref === tw.tab))?.url;
        if (url) browse({ url }, cx);
      },
      act: (row, cx) => epicAct(this, row, cx),
      doneToggle: (cx) => { if (tw.doneOpen.has(tw.tab)) tw.doneOpen.delete(tw.tab); else tw.doneOpen.add(tw.tab); cx.notify(); },
    };
  },
};
