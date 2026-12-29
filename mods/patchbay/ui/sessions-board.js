import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { icon } from "./icons.js";
import { signal, glyphOf } from "./signal.js";
import { worldMark } from "./kit.js";
import { ageOf } from "./task-pane.js";
import { stop, cardFrame, cardLine, cardTitle, cardFoot, quietRow, moreRow, columnBody, columnFrame, splitBoard } from "./board-kit.js";
import { finishedUnread } from "../lib/unread.js";
import { closedWord } from "../lib/parked.js";
import { dayWord } from "../lib/status-days.js";

const COUNT_COLOR = { working: "run", mine: "wait" };
const LOCK_GAP = 6;
const DOUBLE_CLICK = 2;
const DAY_GAP = 4;

export function parkedLine(parked, { lang, now, t, color, aged = true }, tk) {
  const reason = String(parked.reason ?? "").trim() || t("parked.bare");
  return h_flex().flex_1().min_w(0).gap(LOCK_GAP).items_center()
    .child(icon("lock", color, tk))
    .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(color).child([reason, aged && ageOf({ lang, now }, parked.at)].filter(Boolean).join(t("sep"))));
}

const wordsColor = (card, c) => (card.state === "waiting" ? c.wait : c.fg3);

function newsLine(news, { t, color }, tk) {
  return h_flex().flex_1().min_w(0).gap(LOCK_GAP).items_center()
    .child(icon("lock", color, tk))
    .child(div().flex_1().min_w(0).truncate().text_size(12).font_weight(500).text_color(color).child(t("sessions.news", { what: news })));
}

function footLine(card, m, t, tk) {
  const c = tk.color;
  if (card.parked && card.news) return newsLine(card.news, { t, color: c.fg }, tk);
  if (card.parked) return parkedLine(card.parked, { lang: m.lang, now: m.now, t, color: c.fg2, aged: false }, tk);
  return div().flex_1().min_w(0).truncate().text_size(12).text_color(wordsColor(card, c)).child(card.words ?? "");
}

const markOf = (card, tk, t) => (card.closed
  ? div().flex_none().whitespace_nowrap().text_size(11).text_color(card.stopped?.cut ? tk.color.wait : tk.color.fg3).child(t(closedWord(card)))
  : signal(card.state, tk, glyphOf(card.program), card.id));

function jump(card, h, cx) {
  if (card.closed && !card.gone) h.sessionResume(card, cx);
  else if (!card.closed && card.tab) h.sessionOpen(card, cx);
}

const cardClick = (card, h) => (cx, e) => (e?.click_count === DOUBLE_CLICK ? jump(card, h, cx) : h.sessionCard(card, cx));

function sessionCard(card, m, tk, t, h) {
  const c = tk.color;
  const ownPicture = Boolean(card.program?.pic) && !card.closed;
  const line1 = cardLine(tk)
    .child(ownPicture ? markOf(card, tk, t) : worldMark(card.hue, tk, card.pic))
    .child(div().min_w(0).truncate().text_size(11).font_weight(500).text_color(c.fg2).child(card.project ?? t("sidebar.other")))
    .when(Boolean(card.task), (x) => x.child(div().flex_none().font_family(tk.font.mono).text_size(11).font_weight(500).text_color(c.fg3).child(card.task)))
    .when(!ownPicture, (x) => x.child(markOf(card, tk, t)))
    .child(div().flex_1().flex().justify_end().text_size(11).text_color(c.fg3).whitespace_nowrap()
      .child(card.state === "working" ? "" : ageOf(m, card.since)));
  const foot = cardFoot(tk).child(footLine(card, m, t, tk));
  return cardFrame(`pb-sessions-card-${card.id}`, { picked: card.id === m.session?.id, onClick: cardClick(card, h) }, tk)
    .child(line1).child(cardTitle(card.name, finishedUnread(card) || Boolean(card.parked && card.news), tk)).child(foot);
}

function moreLine(col, open, tk, t, h) {
  const text = open ? t("tasks.more.less") : col.more.asleep > 0 && t("sessions.more.asleep", { n: col.more.asleep });
  return text ? moreRow(`pb-sessions-more-${col.id}`, text, (cx) => h.sessionsMore(col.id, cx), tk) : null;
}

function dayHead(day, tk, t, h) {
  const c = tk.color;
  return h_flex().id(`pb-sessions-day-${day.key}`).h(tk.size.row).flex_none().px(tk.board.inset).gap(DAY_GAP).items_center().cursor_pointer()
    .text_size(13).font_weight(500).text_color(c.fg3).hover((x) => x.text_color(c.fg2))
    .on_click(stop((cx) => h.sessionsDay(day.key, cx)))
    .child(div().child(dayWord(t, day.day, day.rows[0].since)))
    .child(icon(day.open ? "chevron-down" : "chevron-right", c.fg3, tk));
}

function columnCards(col, m, tk, t, h) {
  const card = (x) => sessionCard(x, m, tk, t, h);
  if (!col.days) return col.cards.map(card);
  return [...col.days.flatMap((d) => [dayHead(d, tk, t, h), ...(d.open ? d.rows.map(card) : [])]), ...col.asleep.map(card)];
}

function column(col, m, tk, t, h) {
  const c = tk.color;
  const open = Boolean(m.sessionsExpanded?.has?.(col.id));
  const more = m.sessions.searching ? null : moreLine(col, open && col.cards.some((x) => x.asleep), tk, t, h);
  const body = columnBody(`pb-sessions-col-${col.id}`, tk)
    .children(columnCards(col, m, tk, t, h))
    .when(col.cards.length === 0, (x) => x.child(quietRow(t("tasks.empty"), tk)))
    .when(Boolean(more), (x) => x.child(more));
  return columnFrame(t(`sessions.col.${col.id}`), { count: col.count, countColor: c[(col.count > 0 && COUNT_COLOR[col.id]) || "fg3"] }, body, tk);
}

export const sessionsBarModel = (m) => ({ kind: "sessions", worlds: m.worlds ?? [], world: m.world ?? null });

export function sessionsBody(m, tk, t, h, { quiet, pane = null }) {
  const empty = m.sessions.searching && m.sessions.columns.every((col) => col.cards.length === 0);
  if (empty) return quiet(t("tasks.nothing", { q: (m.find?.query ?? "").trim() }));
  return splitBoard(m.sessions.columns, { pane, paneColumn: m.session?.column, draw: (col) => column(col, m, tk, t, h) }, tk);
}
