import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { isLow } from "../lib/free.js";
import { t } from "../lib/i18n.js";
import { ALL } from "../lib/model.js";
import { changedText, countText, sizeText, whyText } from "../lib/words.js";
import { ASK_LINES, askAll, askHeight, askOne, smallButton } from "./ask.js";
import { icon } from "./icons.js";
import { listBlock } from "./kit.js";
import { POPUP_FRAME, popupBlockHeight, popupCell, popupEnd, popupFrame, popupHead } from "./popup-frame.js";

export const WIDTH = 420;
const LIST_MAX = 440;
const FOOT_TOP = 6;
const SIZE_W = 56;
const NAME_LINE = 20, META_LINE = 16;
const SUMMARY = Object.freeze({ py: 10, line: 20, gap: 8, meter: 6, radius: 3 });
const SUMMARY_HEIGHT = 2 * SUMMARY.py + SUMMARY.line + 2 * SUMMARY.gap + SUMMARY.meter + META_LINE;
const MARK = Object.freeze({ size: 8, gap: 6, radius: 2 });
const TONES = { ready: "done", unsaved: "run", commits: "run", valuable: "run" };

const { px, gap, mx, mb } = POPUP_FRAME;
const leftOf = (tk) => px + tk.size.icon + gap;
const canAsk = (m, row) => m.askedOne && m.asked === row.id;
const asksAll = (m) => m.asked === ALL && m.ready.n > 0;
const isUnlisted = (m) => !m.listed && m.unread.includes("folders");
const hasSize = (m) => m.listed && (m.herdrKb > 0 || !m.left);
const hasFoot = (m) => !m.askedOne && (m.small > 0 || m.open || m.ready.n > 0);

function listHeight(m, size) {
  const asked = m.groups.some((group) => group.rows.some((row) => canAsk(m, row))) ? askHeight(ASK_LINES.one) : 0;
  return m.groups.reduce((sum, group) => sum + size.row + popupBlockHeight(group.rows.length, size), asked) || size.row;
}

function footHeight(m, size) {
  if (asksAll(m)) return FOOT_TOP + askHeight(ASK_LINES.all);
  return hasFoot(m) ? FOOT_TOP + size.row : 0;
}

const unreadHeight = (m, size) => (m.unread.length ? size.row2 + mb : 0);

export const diskHeight = (m, size, most = Infinity) => Math.min(most,
  POPUP_FRAME.head + SUMMARY_HEIGHT + mb + unreadHeight(m, size) + Math.min(LIST_MAX, listHeight(m, size)) + footHeight(m, size) + POPUP_FRAME.edge);

const mono = (v, kb, color, none = "") => div().w(SIZE_W).flex_none().flex().justify_end().font_family(v.tk.font?.mono ?? "JetBrains Mono").text_size(12).font_weight(600)
  .text_color(color).child(kb == null ? none : sizeText(kb, v.lang));
const small = (v, text) => div().flex_none().text_size(11).text_color(v.c.fg3).child(text);

function emptyKey(m) {
  if (isUnlisted(m)) return "unlisted";
  if (!m.listed) return "looking";
  return m.left ? "measuring" : "empty";
}

const waitingText = (v, m) => (isUnlisted(m) ? "" : t(v.lang, emptyKey(m)));

function head(v, m) {
  const text = hasSize(m) ? t(v.lang, m.left ? "head.counting" : "head", { size: sizeText(m.herdrKb, v.lang) }) : waitingText(v, m);
  return popupHead(icon("disk", v.c.fg2, v.tk), t(v.lang, "title"), small(v, text), v.tk);
}

function meter(v, { totalKb, freeKb }, herdrKb, low) {
  const width = WIDTH - 2 * mx - leftOf(v.tk) - px;
  const wide = (kb) => Math.round((width * kb) / totalKb);
  const others = wide(Math.max(0, totalKb - freeKb - herdrKb));
  return h_flex().w(width).h(SUMMARY.meter).flex_none().my(SUMMARY.gap).rounded(SUMMARY.radius).overflow_hidden().bg(v.c.line)
    .child(div().h_full().w(others).flex_none().bg(low ? v.c.wait : v.c.fg3))
    .child(div().h_full().w(wide(herdrKb)).flex_none().bg(v.c.acc));
}

function summary(v, m) {
  const block = v_flex().h(SUMMARY_HEIGHT).flex_none().mx(mx).mb(mb).pl(leftOf(v.tk)).pr(px).py(SUMMARY.py).rounded(v.tk.size.rBox).bg(v.c.block);
  if (!m.space) return block.child(div().text_color(v.c.fg2).child(t(v.lang, m.unread.includes("space") ? "free.unknown" : "free.looking")));
  return block
    .child(h_flex().h(SUMMARY.line).flex_none().justify_between().child(div().font_weight(600).child(t(v.lang, "free", { size: sizeText(m.space.freeKb, v.lang) })))
      .child(small(v, t(v.lang, "free.of", { size: sizeText(m.space.totalKb, v.lang) }))))
    .child(meter(v, m.space, m.herdrKb, isLow(m.space)))
    .child(h_flex().gap(MARK.gap).items_center().child(div().size(MARK.size).flex_none().rounded(MARK.radius).bg(v.c.acc)).child(small(v, t(v.lang, hasSize(m) ? "herdr" : "herdr.bare", { size: sizeText(m.herdrKb, v.lang) }))));
}

function unreadRow(v, m) {
  const what = m.unread.map((kind) => t(v.lang, `unread.${kind}`)).join(", ");
  return h_flex().h(v.tk.size.row2).flex_none().mx(mx).mb(mb).px(px).gap(gap).items_center().rounded(v.tk.size.rBox).bg(v.c.block)
    .child(popupCell(v.tk))
    .child(v_flex().flex_1().min_w(0)
      .child(div().h(NAME_LINE).truncate().child(t(v.lang, "unread")))
      .child(div().h(META_LINE).truncate().text_size(11).text_color(v.c.wait).child(what)))
    .child(smallButton(v, "pb-disk-again", t(v.lang, "again"), { onClick: (cx) => v.h.again(cx) }));
}

const errorText = (row, lang) => {
  if (row.error.silent) return t(lang, "error.silent");
  return row.error.changed ? t(lang, "error.changed", { why: whyText(row.verdict, lang) }) : t(lang, "error.git", row.error);
};

function metaOf(v, row) {
  const quiet = v.c.blockQuiet ?? v.c.fg3, lang = v.lang;
  if (row.removing) return [t(lang, "removing"), quiet];
  if (row.error) return [errorText(row, lang), v.c.wait];
  if (row.kind === "copy") return [whyText(row.verdict, lang), v.c[TONES[row.verdict?.why]] ?? quiet];
  return [row.kind === "folder" ? t(lang, "why.folder") : changedText(row.at, v.now, lang), quiet];
}

function line(v, m, row) {
  const [meta, tone] = metaOf(v, row);
  const canRemove = row.verdict?.why === "ready" && !row.removing && !canAsk(m, row);
  return h_flex().h(v.tk.size.row2).flex_none().px(px).gap(gap).items_center()
    .child(popupCell(v.tk, icon(row.kind === "copy" ? "branch" : "folder", v.c.fg2, v.tk)))
    .child(v_flex().flex_1().min_w(0)
      .child(div().h(NAME_LINE).truncate().child(row.name ?? t(v.lang, "files")))
      .child(div().h(META_LINE).truncate().text_size(11).text_color(tone).child(meta)))
    .when(canRemove, (x) => x.child(smallButton(v, `pb-disk-remove-${row.id}`, t(v.lang, "remove"), { onClick: (cx) => v.h.ask(row.id, cx) })))
    .child(row.sizeFailed ? mono(v, null, v.c.fg3, t(v.lang, "size.none")) : mono(v, row.kb, v.c.fg));
}

const rowView = (v, m, row) => v_flex().id(`pb-disk-${row.id}`).flex_none().child(line(v, m, row))
  .when(canAsk(m, row), (x) => x.child(askOne(v, row, leftOf(v.tk))));

function titleOf(v, group) {
  if (group.kind === "rest") return t(v.lang, "rest");
  return group.kind === "files" ? t(v.lang, "coordinator", { name: group.title }) : group.title;
}

const groupView = (v, m, group) => [
  h_flex().h(v.tk.size.row).flex_none().mx(mx).px(px).gap(gap).items_center().child(popupCell(v.tk))
    .child(div().flex_1().min_w(0).truncate().font_weight(600).child(titleOf(v, group))).child(mono(v, group.kb, v.c.fg2)),
  listBlock(group.rows.map((row) => rowView(v, m, row)), { lineFrom: leftOf(v.tk) }, v.tk),
];

const emptyLine = (v, m) => h_flex().h(v.tk.size.row).flex_none().ml(mx + leftOf(v.tk)).items_center().text_size(12).text_color(v.c.fg3)
  .child(t(v.lang, emptyKey(m)));

function fold(v, m) {
  const text = m.left ? t(v.lang, "counting", { n: m.left }) : t(v.lang, "smaller", { n: m.small });
  return h_flex().id("pb-disk-fold").h(v.tk.size.row).flex_1().min_w(0).px(px).gap(gap).items_center().rounded(v.tk.size.r).cursor_pointer()
    .text_size(12).text_color(v.c.fg3).hover((s) => s.bg(v.c.raise)).on_click((_e, cx) => v.h.toggle(cx))
    .child(popupCell(v.tk, icon(m.open ? "chevron-down" : "chevron-right", v.c.fg3, v.tk)))
    .child(div().flex_1().min_w(0).truncate().child(text));
}

function allText(v, ready) {
  return ready.measured ? countText("all", ready.n, v.lang, { size: sizeText(ready.kb, v.lang) }) : t(v.lang, "all.bare", { n: ready.n });
}

function foot(v, m) {
  if (asksAll(m)) return v_flex().flex_none().mt(FOOT_TOP).mx(mx).rounded(v.tk.size.rBox).bg(v.c.block).child(askAll(v, m.ready, leftOf(v.tk)));
  return h_flex().flex_none().mt(FOOT_TOP).mx(mx).pr(px).gap(gap).items_center()
    .child(m.small > 0 || m.open ? fold(v, m) : div().h(v.tk.size.row).flex_1())
    .when(m.ready.n > 0, (x) => x.child(smallButton(v, "pb-disk-all", allText(v, m.ready), { onClick: (cx) => v.h.ask(ALL, cx) })));
}

export function diskView(m, tk, lang, h, { most = Infinity, now = Date.now() } = {}) {
  const v = { tk, lang, h, now, c: tk.color };
  return popupFrame("pb-disk", diskHeight(m, tk.size, most), tk)
    .child(head(v, m)).child(summary(v, m))
    .when(m.unread.length > 0, (x) => x.child(unreadRow(v, m)))
    .child(v_flex().id("pb-disk-list").flex_1().min_h(0).overflow_y_scrollbar().children(m.groups.length ? m.groups.flatMap((group) => groupView(v, m, group)) : [emptyLine(v, m)]))
    .when(hasFoot(m), (x) => x.child(foot(v, m)))
    .child(popupEnd());
}
