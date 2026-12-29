import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { icon } from "./icons.js";
import { signal, glyphOf } from "./signal.js";
import { button } from "./controls.js";
import { finishedUnread } from "../lib/unread.js";
import { unreadDot } from "./unread.js";

export const ROW_PX = 8;
export const BLOCK_EDGE = 6;
const ROW_GAP = 8;
const WORDS_GAP = 4;
const TOP_LINE = 20;
const SECOND_LINE = 16;
const CHIP_PAD = 6;
const CHIP_CORNER = 4;
const QUEUE_KEY_W = 118;
export const STORY_KEY_W = 72;
const STATUS_W = 116;
const PERSON_W = 96;
const AFTER_MAX = 200;
const MONO_CH = 7;
const TEXT_CH = 7;

export const stop = (f) => (e, cx) => { cx.stop_propagation(); f(cx); };
export const quietOn = (tk) => tk.color.blockQuiet ?? tk.color.fg3;
export const monoText = (text, tk, { width, color } = {}) => div().flex_none().when(width != null, (x) => x.w(width))
  .font_family(tk.font.mono).text_size(11).font_weight(500).text_color(color ?? tk.color.fg2).child(text);

function buildWords(checks, tk, t) {
  const c = tk.color;
  const failed = checks.find((x) => x.outcome === "fail");
  if (failed) return [icon("x", c.wait, tk), t("epic.build.fail", { name: failed.name })];
  const running = checks.find((x) => x.outcome === "run");
  if (running) return [signal("working", tk, null, `check:${running.name}`), t("epic.build.run")];
  return checks.length ? [icon("check", c.done, tk), t("epic.build.ok")] : null;
}

function prWords(pr, tail, tk, t) {
  const sep = t("sep");
  const build = buildWords(pr.checks ?? [], tk, t);
  const after = [pr.approval?.state === "approved" ? t("epic.approved") : null, tail].filter(Boolean).map((s) => `${sep}${s}`).join("");
  const rest = (text) => div().flex_1().min_w(0).truncate().child(text);
  return h_flex().flex_1().min_w(0).gap(WORDS_GAP).items_center().overflow_hidden().text_size(12).text_color(quietOn(tk))
    .when(!build, (x) => x.child(rest(`${pr.label}${after}`)))
    .when(Boolean(build), (x) => x.child(div().flex_none().child(`${pr.label}${sep}`)).child(build[0]).child(rest(`${build[1]}${after}`)));
}

function plainWords(row, tail, tk, t) {
  const w = row.words;
  const main = { working: t("epic.working"), idle: t("epic.idle"), ready: t("epic.readyNote"), free: t("epic.freeNote"), ask: w.text || t("epic.asks") }[w.kind] ?? w.text;
  return div().flex_1().min_w(0).truncate().text_size(12).text_color(w.kind === "ask" ? tk.color.fg : quietOn(tk))
    .child([main, tail].filter(Boolean).join(t("sep")));
}

function wordsOf(row, tk, t) {
  const tail = row.waits > 0 ? t("epic.waits", { n: row.waits }) : null;
  return row.words.pr && row.words.kind === "pr" ? prWords(row.words.pr, tail, tk, t) : plainWords(row, tail, tk, t);
}

export function chipOf(text, tk) {
  return h_flex().flex_none().h(SECOND_LINE).px(CHIP_PAD).items_center().rounded(CHIP_CORNER).bg(tk.color.raise)
    .child(div().text_size(11).font_weight(500).text_color(tk.color.fg2).child(text));
}

const lampOf = (row, tk) => (row.session ? signal(row.state, tk, glyphOf(row.program), row.id) : icon("ring", tk.color.fg3, tk));

function actOf(row, tk, t, h) {
  const ghost = row.action === "start";
  return button(`pb-epic-act-${row.id}`, t(`epic.act.${row.action}`), {
    primary: row.action === "review", ghost, onClick: (_e, cx) => h.act(row, cx) }, tk);
}

const lit = (el, on, tk) => (on ? el.bg(tk.color.sel) : el.hover((s) => s.bg(tk.color.raise)));

export function actRow(row, tk, t, h, { on = false, keyW = null } = {}) {
  const c = tk.color;
  const top = h_flex().h(TOP_LINE).gap(ROW_GAP).items_center().child(monoText(row.key, tk, { width: keyW }))
    .child(div().flex_1().min_w(0).truncate().text_size(13).font_weight(500).text_color(c.fg).child(row.title))
    .when(finishedUnread(row), (x) => x.child(unreadDot(tk)));
  const second = h_flex().h(SECOND_LINE).gap(CHIP_PAD).items_center()
    .when(Boolean(row.chip), (x) => x.child(chipOf(row.chip, tk))).child(wordsOf(row, tk, t));
  return lit(h_flex().id(`pb-epic-row-${row.id}`).h(tk.size.row2).flex_none().px(ROW_PX).gap(ROW_GAP).items_center(), on, tk)
    .cursor_pointer().on_click(stop((cx) => h.row(row, cx)))
    .child(lampOf(row, tk))
    .child(v_flex().flex_1().min_w(0).justify_center().child(top).child(second))
    .when(Boolean(row.action), (x) => x.child(actOf(row, tk, t, h)));
}

function lineRow(id, row, tk, h, { keyLook, on }) {
  return lit(h_flex().id(id).h(tk.size.row).flex_none().px(ROW_PX).gap(ROW_GAP).items_center(), on, tk)
    .cursor_pointer().on_click(stop((cx) => h.row(row, cx)))
    .child(monoText(row.key, tk, keyLook));
}

const titleText = (title, color) => div().flex_1().min_w(0).truncate().text_size(13).text_color(color).child(title);

const afterWords = (row, t) => {
  const after = row.reason?.after ?? [];
  return after.length ? t("epic.after", { keys: after.join(t("sep")) }) : "";
};

const longest = (texts) => Math.max(0, ...texts.map((x) => x.length));

export const keyWidth = (rows) => Math.min(QUEUE_KEY_W, longest(rows.map((r) => r.key)) * MONO_CH);

export function queueWidths(rows, t) {
  return {
    keyW: keyWidth(rows) + ROW_GAP,
    afterW: Math.min(AFTER_MAX, longest(rows.map((r) => afterWords(r, t))) * TEXT_CH),
  };
}

export function queueRow(row, tk, t, h, { on = false, keyW = QUEUE_KEY_W, afterW = AFTER_MAX } = {}) {
  return lineRow(`pb-epic-q-${row.id}`, row, tk, h, { keyLook: { width: keyW }, on }).child(titleText(row.title, tk.color.fg2))
    .child(h_flex().w(afterW).flex_none().justify_end().child(div().min_w(0).truncate().text_size(11).text_color(quietOn(tk)).child(afterWords(row, t))));
}

export function doneRow(row, tk, h, on = false) {
  return lineRow(`pb-epic-done-${row.id}`, row, tk, h, { keyLook: { width: QUEUE_KEY_W, color: tk.color.fg3 }, on }).child(titleText(row.title, tk.color.fg3));
}

export function storyRow(row, tk, t, h, on = false) {
  const c = tk.color;
  const who = div().w(PERSON_W).flex_none().truncate().text_size(11).font_weight(row.mine ? 600 : 400).text_color(row.mine ? c.fg : quietOn(tk))
    .child(row.mine ? t("epic.you") : row.person);
  return lineRow(`pb-epic-j-${row.id}`, row, tk, h, { keyLook: { width: STORY_KEY_W }, on }).child(titleText(row.title, row.mine ? c.fg : c.fg2)).child(who)
    .child(h_flex().w(STATUS_W).flex_none().justify_end().child(chipOf(row.status, tk)));
}
