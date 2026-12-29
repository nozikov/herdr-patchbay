import { detailTarget, paneFacts, detailErrorWords } from "../lib/task-detail.js";
import { epicSubject, cardSubject } from "../lib/task-subject.js";
import { fetchTaskDetail } from "../io.js";
import { neverFetched } from "../lib/tasks-store.js";
import { browse } from "./tasks-epic.js";
import { wholeBoard } from "./tasks-window.js";

const NO_TARGET = { body: "", comments: [], status: "", updatedAt: 0, error: "not found" };
const DETAIL_FAILED = "failed";

function subjectOf(view, pane) {
  const snap = view.tw.snap;
  if (pane.tab === "board") return cardSubject(pane.card, snap);
  return epicSubject(snap?.epics?.[pane.tab], pane.id, { mrs: snap?.mrs, prUrl: pane.prUrl });
}

function rowPick(view, row) {
  const item = (view.tw.snap?.epics?.[view.tw.tab]?.items ?? []).find((i) => i.key === row.id);
  return { id: row.id, key: row.key, title: row.title, url: row.url || item?.url || "", prUrl: row.prUrl ?? null, column: null, target: detailTarget(row.id) };
}

function cardPick(view, card) {
  const mr = card.kind === "mr" ? (view.tw.snap?.mrs ?? []).find((m) => m.id === card.id) : null;
  return { id: card.id, key: card.key, title: card.title, url: card.url ?? "", column: card.column, card, target: detailTarget(mr ?? card) };
}

const shownDetail = (d) => d && { body: d.body ?? "", comments: d.comments ?? [], error: d.error ? detailErrorWords(d.error) : null };

function columnNow(pane, board) {
  const cards = (board?.columns ?? []).flatMap((col) => col.cards);
  const card = cards.find((x) => x.id === pane.id) ?? cards.find((x) => pane.key && x.key === pane.key);
  return card?.column ?? pane.column;
}

function paneModel(pane, subject, detail, { lang, now, board }) {
  const from = subject.item ?? subject.mr ?? {};
  return {
    id: pane.id, column: pane.tab === "board" ? columnNow(pane, board) : null, ref: pane.target?.key ?? pane.id, key: pane.key, title: from.title || pane.title, url: pane.url,
    status: detail?.status || from.status || "", updatedAt: detail?.updatedAt || from.updatedAt || 0, facts: paneFacts(subject),
    detail: shownDetail(detail), lang, now,
  };
}

export const tasksPaneMethods = {
  initTasksPane() {
    this.tw.pane = null;
    this.tw.details = new Map();
  },

  tasksPaneOpen(pick, cx) {
    const tw = this.tw;
    const same = tw.pane?.tab === tw.tab && tw.pane.id === pick.id;
    tw.pane = same ? null : { ...pick, tab: tw.tab };
    if (tw.pane?.target) this.tasksPaneFetch(tw.pane.target, cx);
    cx.notify();
  },

  tasksPaneLand(cx) {
    const tw = this.tw, id = tw.want;
    if (!id || !tw.snap || !this.config || neverFetched(tw.snap)) return;
    tw.want = null;
    const card = wholeBoard(this, tw.snap, Date.now()).columns.flatMap((c) => c.cards).find((c) => c.id === id);
    if (card) this.tasksPaneOpen(cardPick(this, card), cx);
  },

  tasksPaneFetch(target, cx) {
    const read = this.tasksDetailFn ?? fetchTaskDetail;
    cx.spawn(async (cx) => {
      let d;
      try { d = await read(target, { config: this.config, sleep: (ms) => cx.sleep(ms) }); } catch { d = { ...NO_TARGET, error: DETAIL_FAILED }; }
      this.tw.details.set(target.key, d);
      cx.notify();
    });
  },

  tasksPaneClose(cx) {
    const tw = this.tw;
    const open = tw.pane != null && tw.pane.tab === tw.tab;
    tw.pane = null;
    if (open) cx.notify();
    return open;
  },

  tasksPaneModel(lang, now, board = null) {
    const tw = this.tw, pane = tw.pane;
    if (!pane) return null;
    const subject = pane.tab === tw.tab ? subjectOf(this, pane) : null;
    if (!subject) {
      tw.pane = null;
      return null;
    }
    const detail = pane.target ? tw.details.get(pane.target.key) ?? null : NO_TARGET;
    return paneModel(pane, subject, detail, { lang, now, board });
  },

  tasksPaneHandlers() {
    return {
      card: (card, cx) => this.tasksPaneOpen(cardPick(this, card), cx),
      row: (row, cx) => this.tasksPaneOpen(rowPick(this, row), cx),
      paneClose: (cx) => this.tasksPaneClose(cx),
      paneUrl: (cx) => { if (this.tw.pane?.url) browse({ url: this.tw.pane.url }, cx); },
      link: (url, cx) => browse({ url }, cx),
    };
  },
};
