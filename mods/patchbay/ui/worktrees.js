import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { t } from "../lib/i18n.js";
import { LOSS } from "../lib/worktrees.js";
import { icon } from "./icons.js";
import { signal, glyphOf } from "./signal.js";
import { groupHead } from "./kit.js";
import { button, toggle } from "./controls.js";

const MONO = "JetBrains Mono";
const WARNING_DOT = 8;
const ACTION_COLUMN_W = 76;

const frame = ({ id, title, body, footer }, tk, h) => {
  const c = tk.color;
  return v_flex().id(id).w_full().bg(c.panel).text_color(c.fg).font_family("Inter").text_size(13)
    .child(h_flex().h(48).flex_none().px(16).items_center().text_size(14).font_weight(600)
      .child(div().flex_1().min_w(0).truncate().child(title))
      .child(div().id(`${id}-x`).flex().cursor_pointer().child(icon("x", c.fg3, tk)).on_click((_e, cx) => h.close(cx))))
    .child(v_flex().px(16).pb(16).gap(12).children(body))
    .child(h_flex().flex_none().px(16).py(12).gap(8).items_center().border_t_1().border_color(c.line).children(footer));
};
const hint = (text, tk) => div().flex_1().min_w(0).truncate().text_size(12).text_color(tk.color.fg3).child(text);

const factText = (lang, f) => t(lang, f.kind === "unknown" ? `wt.fact.unknown.${f.check}` : `wt.fact.${f.kind}`, f);
const errorBlock = (text, tk) => div().p(8).rounded(tk.size.r).bg(tk.color.raise).text_size(12).font_family(tk.font?.mono ?? MONO)
  .text_color(tk.color.wait).whitespace_normal().child(text);
const quiet = (text, tk) => div().text_size(12).text_color(tk.color.fg3).child(text);

export function finishView(m, tk, lang, h) {
  const v = finishContext(m, tk, lang, h);
  const err = m.error ? [errorBlock(m.error, tk)] : [];
  const body = finishBody(v, err);
  const hintOr = m.session != null ? hint(t(lang, "wt.hint"), tk) : div().flex_1();
  const footer = finishFooter(v, hintOr);
  return frame({ id: "pb-wt", title: v.wt ? t(lang, "wt.title", { name: v.wt.name }) : t(lang, "wt.title.plain"), body, footer }, tk, h);
}

function finishContext(m, tk, lang, h) {
  const facts = m.facts ?? [];
  return { m, tk, lang, h, c: tk.color, wt: m.worktree, losses: facts.filter((f) => LOSS.has(f.kind)),
    busy: facts.some((f) => f.kind === "busy"), fine: facts.filter((f) => !LOSS.has(f.kind)), on: !m.working };
}

const factLine = (v, f) => h_flex().gap(8).items_center().child(icon("check", v.c.acc, v.tk))
  .child(div().flex_1().min_w(0).truncate().child(factText(v.lang, f)));
const warnBlock = (v, texts) => v_flex().p(8).gap(4).rounded(v.tk.size.r).bg(v.tk.tint?.run ?? `${v.c.run}24`).text_size(12).text_color(v.c.fg2)
  .children(texts.map((text) => h_flex().gap(8).items_start()
    .child(div().mt(4).size(WARNING_DOT).flex_none().rounded(WARNING_DOT / 2).bg(v.c.run))
    .child(div().flex_1().min_w(0).whitespace_normal().child(text))));
const lossBlock = (v) => warnBlock(v, v.losses.map((f) => factText(v.lang, f)));
const asksBlock = (v) => (v.m.asks && !v.m.failed ? [warnBlock(v, [t(v.lang, "wt.asks", { n: v.m.asks })])] : []);
function branchRow(v) {
  const { m, c, tk, lang } = v;
  return h_flex().min_h(36).gap(12).items_center()
    .child(v_flex().flex_1().min_w(0)
      .child(h_flex().gap(4).child(div().child(t(lang, "wt.branch"))).child(div().font_family(tk.font?.mono ?? MONO).text_size(12).text_color(c.fg2).truncate().child(m.branch.name)))
      .when(m.branch.locked, (x) => x.child(div().text_size(12).line_height("16px").text_color(c.fg2).child(t(lang, "wt.branch.locked")))))
    .child(toggle("pb-wt-branch", m.branch.on && !m.branch.locked, (on, _e, cx) => v.h.branch(on, cx), tk, { disabled: m.branch.locked || !v.on }));
}
const pathLine = (v) => div().font_family(v.tk.font?.mono ?? MONO).text_size(12).text_color(v.c.fg2).truncate().child(v.wt.path);

function finishBody(v, err) {
  const { m, c, lang } = v;
  if (!v.wt) return [div().text_color(c.fg2).whitespace_normal().child(t(lang, "wt.plain", { name: m.session })), ...asksBlock(v), ...err];
  if (m.checking) return [pathLine(v), quiet(t(lang, "wt.checking"), v.tk)];
  return [pathLine(v),
    ...(v.fine.length ? [v_flex().gap(4).children(v.fine.map((f) => factLine(v, f)))] : []),
    ...(v.losses.length ? [lossBlock(v)] : []),
    ...asksBlock(v),
    ...(v.busy || !m.branch || m.failed ? [] : [branchRow(v)]),
    ...err];
}

const plainButton = (v, id, text, onClick) => button(id, text, { onClick }, v.tk);
const actButton = (v, id, text, onClick) => button(id, text, { enabled: v.on, onClick }, v.tk);
const mainButton = (v, id, text, onClick) => button(id, text, { primary: true, enabled: v.on, onClick }, v.tk);
const cancelButton = (v) => plainButton(v, "pb-wt-cancel", t(v.lang, "wt.cancel"), (_e, cx) => v.h.close(cx));
const onlyButton = (v) => mainButton(v, "pb-wt-only", t(v.lang, "wt.only"), (_e, cx) => v.h.only(cx));
const forceButtons = (v) => (v.busy ? [] : [actButton(v, "pb-wt-force", t(v.lang, "wt.force"), (_e, cx) => v.h.force(cx))]);

function finishFooter(v, hintOr) {
  const { m, lang } = v;
  if (m.failed) return [div().flex_1(), plainButton(v, "pb-wt-close", t(lang, "wt.close"), (_e, cx) => v.h.close(cx)), ...(m.canOnly ? [onlyButton(v)] : [])];
  if (!v.wt) return [hint(t(lang, "wt.hint"), v.tk), cancelButton(v), mainButton(v, "pb-wt-finish", t(lang, "wt.finish.plain"), (_e, cx) => v.h.only(cx))];
  if (m.checking) return [hintOr, cancelButton(v)];
  if (!v.losses.length) return [hintOr, cancelButton(v), mainButton(v, "pb-wt-finish", t(lang, m.session != null ? "wt.finish" : "wt.remove"), (_e, cx) => v.h.finish(cx))];
  if (m.session == null) return [div().flex_1(), cancelButton(v), ...forceButtons(v)];
  return [div().flex_1(), cancelButton(v), ...forceButtons(v), onlyButton(v)];
}

export function worktreesView(m, tk, lang, h) {
  const c = tk.color;
  const slot = (child) => div().size(tk.size.icon).flex_none().flex().items_center().justify_center().child(child);
  const row = (g, r) => h_flex().id(`pb-wts-${r.id}`).h(tk.size.row).flex_none().px(8).gap(8).items_center().rounded(tk.size.r)
    .hover((s) => s.bg(c.raise))
    .child(g.id === "busy" ? signal(r.state, tk, glyphOf(r.program), r.id) : slot(icon("branch", c.fg3, tk)))
    .child(div().w(184).flex_none().truncate().font_weight(500).text_color(g.id === "busy" ? c.fg2 : c.fg).child(r.name))
    .child(h_flex().flex_1().min_w(0).gap(6).items_center().text_size(12).text_color(c.fg2)
      .when(g.id === "risky", (x) => x.child(div().size(WARNING_DOT).flex_none().rounded(WARNING_DOT / 2).bg(c.run)))
      .child(div().flex_1().min_w(0).truncate().child(r.meta ?? "")))
    .child(div().flex_none().text_size(11).text_color(c.fg3).child(r.age ?? ""))
    .child(h_flex().w(ACTION_COLUMN_W).flex_none().justify_end().when(g.id !== "busy", (x) => x.child(button(`pb-wts-rm-${r.id}`,
      t(lang, g.id === "clean" ? "wt.remove" : "wt.remove.ask"), { ghost: true, enabled: !m.working, onClick: (_e, cx) => h.remove(r.id, cx) }, tk))));
  const clean = (m.groups ?? []).find((g) => g.id === "clean")?.rows.length ?? 0;
  const body = (m.groups ?? []).filter((g) => g.rows.length).map((g) => v_flex().gap(1)
    .child(div().px(8).pb(4).child(groupHead(t(lang, `wt.group.${g.id}`), { count: g.rows.length, dim: g.id === "busy" }, tk)))
    .children(g.rows.map((r) => row(g, r))));
  const err = m.error ? [errorBlock(m.error, tk)] : [];
  return frame({ id: "pb-wts", title: t(lang, "wt.list.title", { name: m.project }),
    body: m.loading ? [quiet(t(lang, "wt.checking"), tk), ...err] : [...(body.length ? body : [quiet(t(lang, "wt.list.empty"), tk)]), ...err],
    footer: [hint(t(lang, "wt.list.hint"), tk), button("pb-wts-close", t(lang, "wt.close"), { onClick: (_e, cx) => h.close(cx) }, tk),
      button("pb-wts-clean", t(lang, "wt.removeClean", { n: clean }), { primary: true, enabled: clean > 0 && !m.loading && !m.working,
        onClick: (_e, cx) => h.removeClean(cx) }, tk)] }, tk, h);
}
