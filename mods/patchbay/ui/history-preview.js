import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { formatWhen } from "../lib/i18n.js";
import { HISTORY_AGENTS } from "../lib/history-agents.js";
import { lastSegment } from "../lib/history.js";
import { icon } from "./icons.js";
import { signal, glyphOf } from "./signal.js";
import { groupHead, listBlock } from "./kit.js";
import { button } from "./controls.js";

export const FIELD_HEIGHT = 28;
export const ROW_PX = 8;
export const BLOCK_EDGE = 6;
export const NAMES_FROM = ROW_PX + 16 + 8;
const TURN_LINE = 20;
const TURN_LINES = 8;
const LATEST_TURNS = 3;

export const quietOnBlock = (tk) => tk.color.blockQuiet ?? tk.color.fg3;

export const sectionHead = (words, opts, tk) => h_flex().h(tk.board.colHead).flex_none().px(BLOCK_EDGE + ROW_PX).items_center()
  .child(groupHead(words, opts, tk));

function dayOf(at, t) {
  if (at == null) return "";
  const d = new Date(at);
  return `${d.getDate()} ${t("chat.months").split(",")[d.getMonth()]}`;
}

function turn(x, row, tk, t, look) {
  const c = tk.color;
  const mine = x.who === "you";
  return h_flex().flex_none().px(ROW_PX).py(8).gap(8).items_start()
    .child(h_flex().size(tk.size.icon).h(TURN_LINE).flex_none().items_center()
      .when(!mine, (s) => s.child(signal("idle", tk, glyphOf(look.program)))))
    .child(v_flex().flex_1().min_w(0).gap(2)
      .child(h_flex().h(TURN_LINE).gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(12).font_weight(600).text_color(c.fg)
          .child(mine ? t("history.you") : HISTORY_AGENTS[row.agent]?.name ?? row.agent))
        .child(div().flex_none().text_size(11).text_color(quietOnBlock(tk)).child(x.at == null ? "" : formatWhen(look.lang, x.at, look.now))))
      .child(div().text_size(13).line_height(`${TURN_LINE}px`).max_h(TURN_LINE * TURN_LINES).overflow_hidden().whitespace_normal()
        .text_color(c.fg).child(x.text)));
}

const turnsBlock = (list, row, tk, t, look) => listBlock(list.map((x) => turn(x, row, tk, t, look)), { lineFrom: NAMES_FROM }, tk);

function turns(row, p, tk, t, look) {
  const latest = (p.last ?? []).slice(-LATEST_TURNS);
  return [
    ...(p.first ? [sectionHead(t("history.first"), null, tk), turnsBlock([p.first], row, tk, t, look)] : []),
    ...(latest.length ? [sectionHead(t("history.latest"), null, tk), turnsBlock(latest, row, tk, t, look)] : []),
  ];
}

function actions(p, tk, t, h) {
  const bar = h_flex().flex_none().gap(4).items_center()
    .child(button("pb-history-id", p.copied ? t("history.copied") : t("history.copyId"), { ghost: true, onClick: (_e, cx) => h.copyId(cx) }, tk));
  if (p.live) return bar.child(button("pb-history-go", t("history.jump"), { primary: true, onClick: (_e, cx) => h.jump(cx) }, tk));
  return bar
    .child(button("pb-history-wt", t("history.worktree"), { onClick: (_e, cx) => h.worktree(cx) }, tk))
    .child(button("pb-history-go", t("history.resume"), { primary: true, enabled: Boolean(p.canResume), onClick: (_e, cx) => h.resume(cx) }, tk));
}

function placeLine(p, tk) {
  const c = tk.color;
  const branch = typeof p.branch === "string" && p.branch !== "";
  return [icon(branch ? "branch" : "folder", c.fg3, tk),
    div().flex_none().font_family(tk.font.mono).text_size(12).font_weight(500).text_color(c.fg).child(branch ? p.branch : lastSegment(p.folder) ?? "")];
}

function noteOf(p, t) {
  if (p.live) return t("history.open");
  if (p.outside) return t("history.outside");
  return p.canResume ? null : t("history.noFolder");
}

function folderLine(p, tk, t) {
  const c = tk.color;
  const note = noteOf(p, t);
  return h_flex().pl(tk.size.icon + 8).min_w(0).gap(4).items_center().text_size(11).text_color(c.fg3)
    .when(Boolean(note), (x) => x.child(div().flex_none().whitespace_nowrap().text_color(c.fg2).child(note))
      .child(div().flex_none().child(t("sep").trim())))
    .child(div().flex_1().min_w(0).truncate().font_family(tk.font.mono).child(p.folder ?? ""));
}

function previewHead(p, tk, t, h) {
  const c = tk.color;
  return v_flex().flex_none().px(BLOCK_EDGE + ROW_PX).pt(12).pb(4).gap(2)
    .child(h_flex().h(FIELD_HEIGHT).gap(8).items_center()
      .children(placeLine(p, tk))
      .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(c.fg3).child(dayOf(p.day, t)))
      .child(actions(p, tk, t, h)))
    .child(folderLine(p, tk, t));
}

export function historyPreview({ row, preview, ...look }, tk, t, h) {
  return v_flex().flex_1().min_w(0).h_full().rounded(tk.size.rBox).bg(tk.color.side).overflow_hidden()
    .child(previewHead(preview, tk, t, h))
    .child(v_flex().flex_1().min_h(0).overflow_y_scrollbar().children(turns(row, preview, tk, t, look)));
}
