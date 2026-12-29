import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { icon } from "./icons.js";
import { signal, glyphOf } from "./signal.js";
import { closedWord } from "../lib/parked.js";
import { groupHead, worldMark } from "./kit.js";
import { button, textInput } from "./controls.js";
import { chipOf, monoText, stop } from "./epic-rows.js";
import { PANE_PAD, PANE_GAP, HEAD_GAP, TITLE_LINE, TITLE_LINES, markdown, headIcon, factLine, rule, ageOf } from "./task-pane.js";

const BLOCK_PAD = 12;
const BLOCK_GAP = 6;
const NOTE_GAP = 2;
const TEXT_LINE = 18;

const valueRow = () => h_flex().flex_1().min_w(0).gap(HEAD_GAP).items_center().overflow_hidden();
const plain = (text, tk) => div().flex_1().min_w(0).truncate().text_size(12).text_color(tk.color.fg2).child(text);

function chipKey(m) {
  return m.closed ? closedWord(m) : `sessions.col.${m.column}`;
}

function paneHead(m, tk, t, h) {
  const c = tk.color;
  const line = h_flex().gap(HEAD_GAP).items_center()
    .child(signal(m.state, tk, glyphOf(m.program), m.id))
    .child(div().flex_none().text_size(12).font_weight(500).text_color(c.fg2).child(m.program?.name ?? ""))
    .child(chipOf(t(chipKey(m)), tk))
    .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(c.fg3).child(ageOf(m, m.since)))
    .child(headIcon("pb-session-pane-x", "x", t("task.close"), (cx) => h.sessionClose(cx), tk));
  const title = div().max_h(TITLE_LINE * TITLE_LINES).overflow_hidden().whitespace_normal()
    .text_size(14).line_height(`${TITLE_LINE}px`).font_weight(600).text_color(c.fg).child(m.name);
  return v_flex().flex_none().gap(HEAD_GAP).child(line).child(title);
}

function facts(m, tk, t) {
  const rows = [
    factLine(t("session.fact.project"), valueRow().child(worldMark(m.hue, tk, m.pic)).child(plain(m.project ?? t("sidebar.other"), tk)), tk),
    m.task && factLine(t("session.fact.task"), valueRow().child(monoText(m.task, tk)).when(Boolean(m.taskTitle), (x) => x.child(plain(m.taskTitle, tk))), tk),
    m.branch && factLine(t("session.fact.branch"), valueRow().child(monoText(m.branch, tk)), tk),
  ];
  return v_flex().flex_none().children(rows.filter(Boolean));
}

const reasonBlock = (tk) => v_flex().flex_none().p(BLOCK_PAD).gap(BLOCK_GAP).rounded(tk.size.r).bg(tk.color.raise);
const lockHead = (title, tk) => h_flex().gap(HEAD_GAP).items_center()
  .child(icon("lock", tk.color.fg2, tk))
  .child(div().flex_none().text_size(12).font_weight(600).text_color(tk.color.fg).child(title));

function parkedBlock(m, tk, t, h) {
  const c = tk.color, reason = String(m.parked.reason ?? "").trim();
  const top = lockHead(t("session.parked"), tk)
    .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(c.fg3).child(ageOf(m, m.parked.at)))
    .child(button("pb-session-unpark", t("menu.unpark"), { onClick: (_e, cx) => h.sessionUnpark(cx) }, tk));
  return reasonBlock(tk).child(top)
    .when(Boolean(reason), (x) => x.child(div().whitespace_normal().text_size(13).line_height(`${TEXT_LINE}px`).text_color(c.fg).child(reason)));
}

function parkingBlock(m, tk, t, h) {
  const c = tk.color;
  const last = h_flex().gap(HEAD_GAP).items_center()
    .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(c.fg3).child(t("park.hint")))
    .child(button("pb-session-park-cancel", t("new.cancel"), { onClick: (_e, cx) => h.sessionParkCancel(cx) }, tk))
    .child(button("pb-session-park-set", t("park.set"), { onClick: (_e, cx) => h.sessionParkSet(cx) }, tk));
  return v_flex().flex_none().gap(HEAD_GAP).child(lockHead(t("park.title"), tk))
    .child(h_flex().child(textInput("pb-session-park-field", m.parking.input, { focused: m.parking.focused }, tk).flex_1().min_w(0)))
    .child(last);
}

function note(m, row, tk) {
  const c = tk.color;
  return v_flex().flex_none().gap(NOTE_GAP)
    .child(div().flex_none().text_size(11).text_color(c.fg3).child(ageOf(m, row.at)))
    .child(div().whitespace_normal().text_size(13).line_height(`${TEXT_LINE}px`).text_color(c.fg).child(row.text));
}

function notes(m, tk, t, h) {
  const add = h_flex().flex_none().gap(HEAD_GAP).items_center()
    .child(textInput("pb-session-note", m.note.input, { focused: m.note.focused }, tk).flex_1().min_w(0))
    .child(button("pb-session-note-add", t("session.note.add"), { onClick: (_e, cx) => h.sessionNote(cx) }, tk));
  return [groupHead(t("session.notes"), { count: m.notes.length }, tk), ...m.notes.map((row) => note(m, row, tk)), add];
}

const loadingLine = (tk, t) => div().flex_none().text_size(12).text_color(tk.color.fg3).child(t("task.loading"));

function foldHead(id, title, open, onFold, tk) {
  return h_flex().id(id).flex_none().items_center().cursor_pointer()
    .on_click(stop((cx) => onFold(cx)))
    .child(groupHead(title, null, tk).flex_1())
    .child(icon(open ? "chevron-down" : "chevron-right", tk.color.fg3, tk));
}

const foldPart = (head, open, body, tk) => (open ? [head, body(), rule(tk)] : [head, rule(tk)]);

function aboutPart(m, tk, t, h) {
  if (!m.about?.text && !m.about?.loading) return [];
  const body = () => (m.about.loading ? loadingLine(tk, t) : markdown(`pb-session-about-${m.id}`, m.about.text, h));
  const head = foldHead("pb-session-about", t(`session.about.${m.about.kind}`), m.aboutOpen, (cx) => h.sessionAboutFold(cx), tk);
  return foldPart(head, m.aboutOpen, body, tk);
}

function saidPart(m, tk, t, h) {
  if (!m.said) return [];
  const head = foldHead("pb-session-said", t("session.said"), m.saidOpen, (cx) => h.sessionSaidFold(cx), tk);
  return foldPart(head, m.saidOpen, () => markdown(`pb-session-said-${m.id}`, m.said, h), tk);
}

const texts = (m, tk, t, h) => [...aboutPart(m, tk, t, h), ...saidPart(m, tk, t, h)];

const goButton = (m, tk, t, h) => (m.closed
  ? button("pb-session-resume", t("session.open"), { primary: true, enabled: !m.gone, onClick: (_e, cx) => h.sessionResume(m, cx) }, tk)
  : button("pb-session-open", t("session.open"), { primary: true, enabled: m.tab != null, onClick: (_e, cx) => h.sessionOpen(m, cx) }, tk));

function foot(m, tk, t, h) {
  return h_flex().flex_none().px(PANE_PAD).py(BLOCK_PAD).gap(HEAD_GAP).items_center().border_t_1().border_color(tk.color.line)
    .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(tk.color.fg3).child(m.closed && m.gone ? t("sessions.gone") : ""))
    .when(!m.parked && !m.parking, (x) => x.child(button("pb-session-park", t("menu.park"), { onClick: (_e, cx) => h.sessionPark(cx) }, tk)))
    .child(goButton(m, tk, t, h));
}

export function sessionPane(m, tk, t, h) {
  const c = tk.color;
  return v_flex().id("pb-session-pane").min_h(0).rounded(tk.size.rBox).bg(c.side).overflow_hidden()
    .text_color(c.fg).font_family(tk.font.ui).text_size(13)
    .child(v_flex().id("pb-session-pane-scroll").flex_1().min_h(0).p(PANE_PAD).gap(PANE_GAP).overflow_y_scrollbar()
      .child(paneHead(m, tk, t, h))
      .child(facts(m, tk, t))
      .when(Boolean(m.parked), (x) => x.child(parkedBlock(m, tk, t, h)))
      .when(!m.parked && Boolean(m.parking), (x) => x.child(parkingBlock(m, tk, t, h)))
      .child(rule(tk))
      .children(texts(m, tk, t, h))
      .children(notes(m, tk, t, h)))
    .child(foot(m, tk, t, h));
}
