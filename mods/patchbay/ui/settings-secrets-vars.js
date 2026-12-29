import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { errorLine } from "./settings-error.js";
import { FILLED_HEIGHT, button, iconButton, sectionNote, settingRow, staticField, textInput } from "./controls.js";
import { FIELD_W, errorOf, quiet, withErr } from "./settings-secrets-act.js";
import { ago } from "./settings-secrets-card.js";
import { NAME_KEY, VALUE_KEY, busyKey, copyVar, dropVarForm, isCopied, openVarForm, removeVar, submitVar, varErrKey } from "./settings-secrets-vars-act.js";

const NAME_W = 200;
const WHEN_W = 88;
const TEXT = 12;
const GROUP_GAP = 4;
const KEY = "settings.secrets.vars.";
const WAITING = "settings.secrets.waiting";
const ROW_GAP = 8;
const ACTIONS_W = 2 * FILLED_HEIGHT + ROW_GAP;
const WAITING_W = WHEN_W + ROW_GAP + ACTIONS_W;

const whenText = (v, x) => ago(v, Math.max(0, v.now - x.changedAt));

function valueCell(v, x, id) {
  const { t, tk, c } = v;
  const done = isCopied(v, x);
  return h_flex().id(`${id}-cell`).flex_1().min_w_0().overflow_hidden().gap(4).items_center()
    .child(div().id(`${id}-value`).flex_shrink_1().min_w_0().truncate().font_family(tk.font.mono).text_size(TEXT).text_color(c.fg2).tooltip(x.value).child(x.value))
    .child(div().flex_none().child(iconButton(`${id}-copy`, done ? "check" : "copy",
      { tip: t(done ? "chat.copied" : `${KEY}copy`), onClick: (_e, cx) => copyVar(v, x, cx) }, tk)));
}

function rowEnd(v, x, index, id) {
  const { t, tk, c, st } = v;
  if (st.busy === busyKey(index, "remove")) return [div().w(WAITING_W).flex_none().flex().justify_end().child(quiet(v, t(WAITING)))];
  const free = !st.busy && !st.varForm;
  return [
    div().w(WHEN_W).flex_none().flex().justify_end().whitespace_nowrap().text_size(11).text_color(c.fg3).child(whenText(v, x)),
    iconButton(`${id}-change`, "pencil", { tip: t(`${KEY}change`), enabled: free, onClick: (_e, cx) => openVarForm(v, cx, x) }, tk),
    iconButton(`${id}-remove`, "trash", { tip: t(`${KEY}remove`), enabled: free, onClick: (_e, cx) => removeVar(v, x, index, cx) }, tk),
  ];
}

function varRow(v, x, index) {
  const { tk, c, st } = v;
  const id = `pb-sec-var-${index}`;
  const row = h_flex().id(id).h(tk.size.row).flex_none().gap(ROW_GAP).items_center()
    .child(div().w(NAME_W).flex_none().truncate().font_family(tk.font.mono).text_size(TEXT).font_weight(500).child(x.name))
    .child(valueCell(v, x, id))
    .children(rowEnd(v, x, index, id));
  const e = errorOf(v, st.err[busyKey(index, "remove")], varErrKey);
  if (!e.text) return row;
  return v_flex().flex_none().child(row).child(div().pb(4).flex().justify_end().child(errorLine(c, e.text, e.color)));
}

function formButtons(v, key, editing) {
  const { t, tk, st } = v;
  if (st.busy === key) return quiet(v, t(WAITING));
  return h_flex().gap(4)
    .child(button("pb-sec-var-save", t(editing ? "settings.secrets.save" : "settings.secrets.addBtn"), { primary: true, enabled: !st.busy, onClick: (_e, cx) => submitVar(v, cx) }, tk))
    .child(button("pb-sec-var-cancel", t("settings.secrets.cancel"), { ghost: true, enabled: !st.busy, onClick: (_e, cx) => { dropVarForm(st); cx.notify(); } }, tk));
}

function varForm(v) {
  const { t, tk, c, st } = v;
  const f = st.varForm;
  const key = f.key;
  const e = errorOf(v, st.err[key], varErrKey);
  const nameField = f.editing
    ? staticField("pb-sec-var-name", f.editing, { mono: true, width: FIELD_W }, tk)
    : withErr(v, textInput("pb-sec-var-name", f.name, { mono: true, width: FIELD_W }, tk), [NAME_KEY], varErrKey);
  const valueField = withErr(v, textInput("pb-sec-var-value", f.value, { mono: true, width: FIELD_W }, tk), [VALUE_KEY], varErrKey);
  return v_flex().mt(8).px(12).py(4).rounded(tk.size.r).border_1().border_color(c.line)
    .child(settingRow(t("settings.secrets.env"), t(`${KEY}nameSub`), nameField, tk))
    .child(settingRow(t("settings.secrets.value"), t(`${KEY}valueSub`), valueField, tk))
    .child(v_flex().py(8).gap(2).child(formButtons(v, key, Boolean(f.editing))).when(Boolean(e.text), (s) => s.child(errorLine(c, e.text, e.color))));
}

function listBody(v) {
  const { t, tk, c, st } = v;
  if (st.varsOff) return [sectionNote(t(`${KEY}off`), tk).text_color(c.wait)];
  const list = st.vars ?? [];
  return list.length ? list.map((x, i) => varRow(v, x, i)) : [sectionNote(t(`${KEY}empty`), tk)];
}

export function varsTab(v, problem) {
  const { t, tk, st } = v;
  if (st.vloading) return [sectionNote(t(`${KEY}loading`), tk)];
  if (st.verror) return [problem()];
  const rows = !st.varsOff && (st.vars ?? []).length;
  const add = h_flex().mt(rows ? 8 : 0).child(button("pb-sec-var-add", t(`${KEY}add`), { enabled: !st.varForm && !st.busy, onClick: (_e, cx) => openVarForm(v, cx) }, tk));
  return [
    sectionNote(t(`${KEY}lead`), tk),
    v_flex().id("pb-sec-vars").mt(GROUP_GAP).children(listBody(v)),
    st.varForm ? varForm(v) : add,
  ];
}
