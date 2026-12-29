import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { formatAge, formatWhen } from "../lib/i18n.js";
import { icon } from "./icons.js";
import { signal, glyphOf } from "./signal.js";
import { worldMark } from "./kit.js";
import { button, BUTTON_PX } from "./controls.js";
import { tasksHead, sourcesOf, SOURCES } from "./tasks-head.js";
import { epicView } from "./epic.js";
import { taskPane } from "./task-pane.js";
import { stop, cardFrame, cardLine, cardTitle, cardFoot, quietRow, moreRow, columnBody, columnFrame, splitBoard } from "./board-kit.js";
import { parkedLine, sessionsBody, sessionsBarModel } from "./sessions-board.js";
import { sessionPane } from "./session-pane.js";
import { SESSIONS_TAB } from "../lib/parked.js";
import { cardHasNews } from "../lib/tasks.js";

const COUNT_COLOR = { review: "wait", doing: "run" };

function metaText(card, t, lang, now) {
  const m = card.meta ?? {};
  if (m.author != null || m.at != null) {
    const age = m.at != null ? formatAge(lang, Math.max(0, now - m.at)) : null;
    return [m.author, age].filter(Boolean).join(t("sep"));
  }
  if (m.status) return m.status;
  if (m.repo) return String(m.repo).split("/").pop();
  if (Array.isArray(m.mrs)) return m.mrs.join(t("sep"));
  return "";
}

const GHOST_ACTS = new Set(["start", "estimate"]);

function markOf(mark, i, cardId, t, tk) {
  const c = tk.color;
  return h_flex().id(`pb-tasks-mark-${cardId}-${i}`).flex_none().gap(3).items_center().tooltip(t(mark.tip, { n: mark.n }))
    .child(icon(mark.icon, c[mark.tone], tk))
    .when(mark.n != null, (x) => x.child(div().text_size(12).font_weight(600).text_color(c[mark.tone]).child(String(mark.n))));
}

function noteLine(card, t, tk) {
  const c = tk.color, note = card.note, marks = card.marks ?? [];
  const text = note ? t(note.key, note.params ?? undefined) : "";
  return h_flex().flex_1().min_w(0).gap(10).items_center()
    .children(marks.map((mark, i) => markOf(mark, i, card.id, t, tk)))
    .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(note?.tone === "wait" ? c.wait : c.fg3).child(text));
}

export function taskCard(card, tk, t, h, { lang = "en", now = Date.now(), picked = false } = {}) {
  const c = tk.color, MONO = tk.font.mono;
  const meta = metaText(card, t, lang, now);
  const line1 = cardLine(tk)
    .child(worldMark(card.hue, tk, card.pic))
    .child(div().flex_none().font_family(MONO).text_size(11).font_weight(500).text_color(c.fg2).child(card.key))
    .when(Boolean(card.state || card.program), (x) => x.child(signal(card.state, tk, glyphOf(card.program), card.key)))
    .child(div().flex_1().min_w(0).flex().justify_end().text_size(11).text_color(c.fg3).truncate().child(meta))
    .when(Boolean(card.url), (x) => x.child(div().id(`pb-tasks-url-${card.id}`).flex().flex_none().cursor_pointer()
      .tooltip(t("tasks.open")).hover((s) => s.opacity(tk.board.hover))
      .child(icon("external", c.fg3, tk))
      .on_click(stop((cx) => h.url(card, cx)))));
  const act = card.action;
  const foot = cardFoot(tk)
    .when(Boolean(card.parked), (x) => x.child(parkedLine(card.parked, { lang, now, t, color: c.fg3 }, tk)))
    .when(!card.parked, (x) => x.child(noteLine(card, t, tk)))
    .when(Boolean(act), (x) => {
      const ghost = GHOST_ACTS.has(act) || (act === "review" && card.dim);
      const b = button(`pb-tasks-act-${card.id}`, t(`tasks.act.${act}`), {
        primary: act === "review" && !ghost, ghost, onClick: (_e, cx) => h.action(card, cx) }, tk);
      return x.child(ghost ? b.mr(-BUTTON_PX) : b);
    });
  return cardFrame(`pb-tasks-card-${card.id}`, { picked, onClick: (cx) => h.card(card, cx) }, tk)
    .child(line1).child(cardTitle(card.title, cardHasNews(card), tk)).child(foot);
}

function moreLine(col, open, tk, t, h) {
  const parts = open ? [t("tasks.more.less")]
    : ["fresh", "old", "blocked", "rest"].filter((k) => col.more?.[k] > 0).map((k) => t(`tasks.more.${k}`, { n: col.more[k] }));
  if (!parts.length) return null;
  return moreRow(`pb-tasks-more-${col.id}`, parts.join(t("sep")), (cx) => h.more(col.id, cx), tk);
}

function column(col, m, tk, t, h) {
  const c = tk.color;
  const more = m.board.searching ? null : moreLine(col, m.expanded?.has?.(col.id), tk, t, h);
  const body = columnBody(`pb-tasks-col-${col.id}`, tk)
    .children(col.cards.map((card) => taskCard(card, tk, t, h, { lang: m.lang, now: m.now, picked: card.id === m.task?.id })))
    .when(col.cards.length === 0, (x) => x.child(col.id === "review" && m.noRepos
      ? h_flex().id("pb-tasks-norepos").h(tk.size.row).flex_none().px(tk.board.inset).items_center().cursor_pointer()
        .text_size(12).text_color(c.fg3).hover((s) => s.text_color(c.fg))
        .on_click(stop((cx) => h.connect(cx)))
        .child(div().truncate().child(t("tasks.empty.review")))
      : quietRow(t("tasks.empty"), tk)))
    .when(Boolean(more), (x) => x.child(more));
  return columnFrame(t(`tasks.col.${col.id}`), { count: col.count, countColor: c[(col.count > 0 && COUNT_COLOR[col.id]) || "fg3"] }, body, tk);
}

function sinceText(board, m, t) {
  if (!board || board.since == null) return null;
  const when = formatWhen(m.lang, board.since, m.now);
  const s = board.summary ?? {};
  const parts = [["mrs", s.mrs], ["comments", s.comments], ["tasks", s.tasks]].filter(([, n]) => n > 0)
    .map(([k, n]) => t(`tasks.since.${k}`, { n }));
  return parts.length ? t("tasks.since", { when, parts: parts.join(t("sep")) }) : t("tasks.since.none", { when });
}


export function boardBody(m, tk, t, h, { quiet, pane = null }) {
  const empty = m.board.searching && m.board.columns.every((col) => col.cards.length === 0);
  if (empty) return quiet(t("tasks.nothing", { q: (m.find?.query ?? "").trim() }));
  return splitBoard(m.board.columns, { pane, paneColumn: m.task?.column, draw: (col) => column(col, m, tk, t, h) }, tk);
}

function headModel(m, t) {
  const tab = m.tab ?? "board";
  if (tab === SESSIONS_TAB) return { ...m, tab, bar: sessionsBarModel(m), tabs: m.tabs ?? [] };
  const bar = tab === "board" || !m.bar ? { kind: "board", since: sinceText(m.board, m, t), worlds: m.worlds, world: m.world } : m.bar;
  return { ...m, tab, bar, tabs: m.tabs ?? [{ id: "board", label: t("tasks.tab.board") }] };
}

export function tasksView(m, tk, t, h) {
  const c = tk.color, PAD = tk.board.pad;
  const { sources, connected } = sourcesOf(m);
  const hm = headModel(m, t);

  const connectLine = (k) => h_flex().h(tk.size.dense).flex_none().gap(4).items_center().text_size(12)
    .child(div().text_color(c.fg2).child(t(`tasks.connect.${k}`)))
    .when(k !== "github", (x) => x.child(div().text_color(c.fg3).child(t("sep")))
      .child(div().id(`pb-tasks-connect-${k}`).text_color(c.acc).cursor_pointer().child(t("tasks.connect.action"))
        .on_click(stop((cx) => h.connect(k, cx)))));
  const unconnected = SOURCES.filter((k) => !sources[k]?.connected);

  const root = v_flex().id("pb-tasks").size_full().overflow_hidden().rounded(tk.size.rBox).border_1().border_color(c.line)
    .bg(c.panel).text_color(c.fg).font_family(tk.font.ui).text_size(13).when(Boolean(m.handle), (x) => x.track_focus(m.handle))
    .key_context("pb_tasks").on_action("pb_tasks_find", (_e, cx) => h.focusFind?.(cx)).on_action("pb_tasks_find_clear", (_e, cx) => h.clear(cx))
    .child(tasksHead(hm, tk, t, h));
  const quiet = (text) => h_flex().h(tk.size.row).flex_none().px(PAD).items_center().text_size(12).text_color(c.fg3).child(text);

  if (hm.tab === SESSIONS_TAB) {
    return root.child(sessionsBody(m, tk, t, h, { quiet, pane: m.session ? sessionPane(m.session, tk, t, h) : null }));
  }
  if (connected.length === 0) {
    return root.child(v_flex().px(PAD).pb(PAD).children(SOURCES.map(connectLine)));
  }
  const pane = m.task ? taskPane(m.task, tk, t, h) : null;
  if (hm.bar.kind === "epic") return root.child(epicView(m.epic ?? null, tk, t, h, { doneOpen: m.doneOpen === true, picked: m.task?.id ?? null, pane }));
  if (!m.board) return root.child(quiet(t("tasks.loading")));
  return root
    .when(unconnected.length > 0, (x) => x.child(v_flex().px(PAD).flex_none().children(unconnected.map(connectLine))))
    .child(boardBody(m, tk, t, h, { quiet, pane }));
}
