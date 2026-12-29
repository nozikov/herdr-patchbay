import { div } from "gpui-kit";
import { v_flex, h_flex, TextView } from "gpui-base";
import { formatAge } from "../lib/i18n.js";
import { icon } from "./icons.js";
import { signal } from "./signal.js";
import { groupHead } from "./kit.js";
import { chipOf, monoText, stop } from "./epic-rows.js";

export const PANE_PAD = 16;
export const PANE_GAP = 12;
export const HEAD_GAP = 8;
const FACT_LABEL_W = 96;
const FACT_LINE = 22;
const CHECKS_GAP = 12;
const MARK_GAP = 4;
export const TITLE_LINE = 20;
export const TITLE_LINES = 3;
const ERROR_PAD = 8;
const COMMENT_GAP = 2;

export const markdown = (id, text, h) => div().w_full().flex_none()
  .child(TextView.markdown(id, text).selectable(true).on_link_click((url, cx) => h.link(url, cx)));

export const ageOf = (m, at) => (at > 0 ? formatAge(m.lang, Math.max(0, m.now - at)) : "");

export function headIcon(id, name, tip, onClick, tk) {
  return div().id(id).flex().flex_none().cursor_pointer().tooltip(tip).hover((s) => s.opacity(tk.board.hover))
    .child(icon(name, tk.color.fg3, tk)).on_click(stop(onClick));
}

function paneHead(m, tk, t, h) {
  const c = tk.color;
  const line = h_flex().gap(HEAD_GAP).items_center().child(monoText(m.key, tk))
    .when(Boolean(m.status), (x) => x.child(chipOf(m.status, tk)))
    .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(c.fg3).child(ageOf(m, m.updatedAt)))
    .when(Boolean(m.url), (x) => x.child(headIcon("pb-task-pane-url", "external", t("task.open"), (cx) => h.paneUrl(cx), tk)))
    .child(headIcon("pb-task-pane-x", "x", t("task.close"), (cx) => h.paneClose(cx), tk));
  const title = div().max_h(TITLE_LINE * TITLE_LINES).overflow_hidden().whitespace_normal()
    .text_size(14).line_height(`${TITLE_LINE}px`).font_weight(600).text_color(c.fg).child(m.title);
  return v_flex().flex_none().gap(HEAD_GAP).child(line).child(title);
}

function checkMark(check, tk) {
  const c = tk.color;
  const lamp = check.outcome === "run" ? signal("working", tk, null, `check:${check.name}`)
    : icon(check.outcome === "fail" ? "x" : "check", check.outcome === "fail" ? c.wait : c.done, tk);
  return h_flex().flex_none().gap(MARK_GAP).items_center().child(lamp).child(monoText(check.name, tk));
}

const partText = (p, t) => (typeof p === "string" ? p : t(p.key, p.params));
const valueRow = () => h_flex().flex_1().min_w(0).items_center().overflow_hidden();

function factValue(f, tk, t) {
  if (f.checks) {
    return valueRow().gap(CHECKS_GAP).children(f.checks.map((x) => checkMark(x, tk)))
      .when(f.more > 0, (x) => x.child(monoText(t("task.more", { n: f.more }), tk, { color: tk.color.fg3 })));
  }
  if (f.keys) {
    return valueRow().gap(HEAD_GAP).children(f.keys.map((k) => monoText(k.key, tk, { color: k.done ? tk.color.fg3 : tk.color.fg2 })));
  }
  return div().flex_1().min_w(0).truncate().font_family(tk.font.mono).text_size(11).text_color(tk.color.fg2)
    .child(f.parts.map((p) => partText(p, t)).join(t("sep")));
}

export const factLine = (label, value, tk) => h_flex().h(FACT_LINE).flex_none().gap(HEAD_GAP).items_center()
  .child(div().w(FACT_LABEL_W).flex_none().text_size(12).text_color(tk.color.fg3).child(label))
  .child(value);

function facts(m, tk, t) {
  return v_flex().flex_none().children(m.facts.map((f) => factLine(t(`task.fact.${f.id}`), factValue(f, tk, t), tk)));
}

function comment(m, row, i, tk, h) {
  const c = tk.color;
  return v_flex().flex_none().gap(COMMENT_GAP)
    .child(h_flex().gap(HEAD_GAP).items_center()
      .child(div().flex_none().text_size(12).font_weight(500).text_color(c.fg2).child(row.author))
      .child(div().flex_none().text_size(11).text_color(c.fg3).child(ageOf(m, row.at))))
    .child(markdown(`pb-task-md-${m.ref}-${i}`, row.body, h));
}

export const rule = (tk) => div().h(1).flex_none().bg(tk.color.line);

function textParts(m, tk, t, h) {
  const c = tk.color, d = m.detail;
  if (!d) return [div().flex_none().text_size(12).text_color(c.fg3).child(t("task.loading"))];
  if (d.error) {
    return [div().flex_none().p(ERROR_PAD).rounded(tk.size.r).bg(c.raise).font_family(tk.font.mono).text_size(12).text_color(c.wait).child(partText(d.error, t))];
  }
  const body = d.body ? [markdown(`pb-task-md-${m.ref}`, d.body, h), rule(tk)] : [];
  return [...body, groupHead(t("task.comments"), { count: d.comments.length }, tk), ...d.comments.map((row, i) => comment(m, row, i, tk, h))];
}

export function taskPane(m, tk, t, h) {
  const c = tk.color;
  return v_flex().id("pb-task-pane").min_h(0).rounded(tk.size.rBox).bg(c.side).overflow_hidden()
    .text_color(c.fg).font_family(tk.font.ui).text_size(13)
    .child(v_flex().id("pb-task-pane-scroll").flex_1().min_h(0).p(PANE_PAD).gap(PANE_GAP).overflow_y_scrollbar()
      .child(paneHead(m, tk, t, h))
      .when(m.facts.length > 0, (x) => x.child(facts(m, tk, t)))
      .child(rule(tk))
      .children(textParts(m, tk, t, h)));
}
