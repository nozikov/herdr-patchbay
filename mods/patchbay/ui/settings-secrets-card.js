import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { icon } from "./icons.js";
import { errorLine } from "./settings-error.js";
import { button, chips, iconButton, settingRow, staticField, textInput } from "./controls.js";
import { grantLabel, grantTip, secretMeta, shownGrants } from "../lib/secrets-page.js";
import { formatAge, pluralForm } from "../lib/i18n.js";
import { FIELD_W, act, dropValue, errorOf, forget, maskedField, projectPicker, quiet, releaseField, withErr } from "./settings-secrets-act.js";

const HEAD_EXTRA = 4;
const VALUE_W = 200;
const DOTS = "•".repeat(16);
const MINUTE = 60000;
const WAITING = "settings.secrets.waiting";
const CANCEL = "settings.secrets.cancel";

const keyOf = (x, part) => `${x.name}:${part}`;
const idOf = (x, part) => `pb-sec-${x.index}${part ? `-${part}` : ""}`;

export function ago(v, ms) {
  if (ms < MINUTE) return v.t("settings.secrets.justNow");
  return v.t("settings.secrets.ago", { age: formatAge(v.lang, ms) });
}

function metaText(v, x) {
  const m = secretMeta(x, v.now);
  const parts = m.grants ? [v.t(`settings.secrets.commands.${pluralForm(m.grants, v.lang)}`, { n: m.grants })] : [];
  parts.push(m.lastGiven == null ? v.t("settings.secrets.never") : ago(v, Math.max(0, v.now - m.lastGiven)));
  return parts.join(v.t("sep"));
}

export function openValue(v, x, cx) {
  const { st } = v;
  dropValue(st);
  st.shown = null;
  const f = maskedField(v.t("settings.secrets.valueHint"), (cx2) => st.act?.value?.(cx2));
  st.inputs.value = f;
  st.editing = x.name;
  st.err[keyOf(x, "value")] = null;
  f.focus();
  cx?.notify();
}

function toggleCard(v, x, cx) {
  const { st } = v;
  if (st.busy) return;
  const opening = st.open !== x.name;
  forget(st);
  dropValue(st);
  st.open = opening ? x.name : null;
  if (opening && x.unreadable) openValue(v, x, null);
  cx.notify();
}

export function saveValue(v, x, cx) {
  const { st, sec } = v;
  const f = st.inputs.value;
  if (!f) return;
  const value = f.value();
  const key = keyOf(x, "value");
  if (!value) { st.err[key] = "empty"; cx.notify(); return; }
  const call = x.unreadable ? () => sec.secretAdd(x.name, value, [...x.projects]) : () => sec.secretSet(x.name, value);
  act(v, key, call, cx, { release: (ok) => {
    releaseField(f);
    if (st.inputs.value === f) dropValue(st);
    if (!ok && x.unreadable && st.open === x.name) openValue(v, x, null);
  } });
}

function removeControl(v, x) {
  const { t, tk, st } = v;
  if (st.busy === keyOf(x, "remove")) return quiet(v, t(WAITING));
  if (st.confirm !== x.name) {
    return iconButton(idOf(x, "remove"), "trash", { tip: t("settings.secrets.remove"), enabled: !st.busy,
      onClick: (_e, cx) => { st.confirm = x.name; st.err[keyOf(x, "remove")] = null; cx.notify(); } }, tk);
  }
  const free = !st.busy;
  return h_flex().min_w(0).gap(4).items_center()
    .child(div().id(idOf(x, "remove-ask")).min_w(0).truncate().text_size(12).text_color(v.c.fg2)
      .on_click((_e, cx) => cx.stop_propagation()).child(t("settings.secrets.removeAsk", { name: x.name })))
    .child(button(idOf(x, "remove-yes"), t("settings.secrets.remove"), { enabled: free, onClick: (_e, cx) => act(v, keyOf(x, "remove"), () => v.sec.secretRemove(x.name), cx, {
      release: (ok) => {
        st.confirm = null;
        if (ok && st.open === x.name) { forget(st); dropValue(st); st.open = null; }
      },
    }) }, tk))
    .child(button(idOf(x, "remove-no"), t(CANCEL), { ghost: true, enabled: free, onClick: (_e, cx) => { st.confirm = null; cx.notify(); } }, tk));
}

function head(v, x, open) {
  const { t, tk, c, st } = v;
  return h_flex().id(idOf(x)).h(tk.size.row + HEAD_EXTRA).flex_none().px(8).gap(8).items_center()
    .when(!st.busy, (s) => s.cursor_pointer().on_click((_e, cx) => { cx.stop_propagation(); toggleCard(v, x, cx); }))
    .child(icon(open ? "chevron-down" : "chevron-right", c.fg3, tk))
    .child(div().flex_1().min_w(0).truncate().font_family(tk.font.mono).text_size(12).font_weight(500).child(x.name))
    .when(st.confirm !== x.name, (s) => s.child(div().flex_none().text_size(11).text_color(x.unreadable ? c.wait : c.fg3)
      .child(x.unreadable ? t("settings.secrets.unreadable") : metaText(v, x))))
    .when(open, (s) => s.child(removeControl(v, x)));
}

function editControl(v, x) {
  const { t, tk, st } = v;
  return h_flex().gap(8).items_center()
    .child(textInput(idOf(x, "new-value"), st.inputs.value, { focused: true, mono: true, width: VALUE_W }, tk))
    .child(button(idOf(x, "save"), t("settings.secrets.save"), { primary: true, enabled: !st.busy, onClick: (_e, cx) => saveValue(v, x, cx) }, tk))
    .child(button(idOf(x, "cancel"), t(CANCEL), { ghost: true, enabled: !st.busy, onClick: (_e, cx) => { dropValue(st); cx.notify(); } }, tk));
}

function valueControl(v, x) {
  const { t, tk, st } = v;
  if (st.busy === keyOf(x, "value") || st.busy === keyOf(x, "show")) return quiet(v, t(WAITING));
  if (editingValue(v, x)) return editControl(v, x);
  const shown = st.shown?.name === x.name;
  const show = (_e, cx) => {
    if (shown) { st.shown = null; cx.notify(); return; }
    act(v, keyOf(x, "show"), () => v.sec.secretShow(x.name), cx, { reload: false, after: (r) => { st.shown = { name: x.name, value: String(r.value ?? "") }; } });
  };
  return h_flex().gap(4).items_center()
    .child(staticField(idOf(x, "value"), shown ? st.shown.value : DOTS, { mono: true, width: VALUE_W }, tk))
    .child(iconButton(idOf(x, "show"), shown ? "eye-off" : "eye", { tip: t(shown ? "settings.secrets.hide" : "settings.secrets.show"), enabled: shown || !st.busy, onClick: show }, tk))
    .child(iconButton(idOf(x, "change"), "pencil", { tip: t("settings.secrets.change"), enabled: !st.busy, onClick: (_e, cx) => openValue(v, x, cx) }, tk));
}

function widenControl(v, x, key) {
  const { t, tk, st } = v;
  const free = !st.busy;
  return h_flex().flex_none().gap(4).items_center()
    .child(div().text_size(12).text_color(v.c.fg2).child(t("settings.secrets.widenAsk")))
    .child(button(idOf(x, "widen-yes"), t("settings.secrets.widen"), { enabled: free,
      onClick: (_e, cx) => act(v, key, () => v.sec.secretProjects(x.name, []), cx, { release: () => { st.widen = null; } }) }, tk))
    .child(button(idOf(x, "widen-no"), t(CANCEL), { ghost: true, enabled: free, onClick: (_e, cx) => { st.widen = null; cx.notify(); } }, tk));
}

function projectsControl(v, x) {
  const { t, st } = v;
  const key = keyOf(x, "projects");
  if (st.busy === key) return quiet(v, t(WAITING));
  if (st.widen === x.name) return widenControl(v, x, key);
  return projectPicker(v, idOf(x), { ids: x.projects, open: st.list === x.name,
    toggle: (on, cx) => { st.list = on ? x.name : null; cx.notify(); },
    change: (ids, cx) => {
      if (!ids.length && x.projects.length) { st.widen = x.name; cx.notify(); return; }
      act(v, key, () => v.sec.secretProjects(x.name, ids), cx);
    } });
}

function grantsControl(v, x) {
  const { t, tk, st } = v;
  const key = keyOf(x, "grants");
  if (st.busy === key) return quiet(v, t("settings.secrets.revoking"));
  const grants = shownGrants(x.grants);
  if (!grants.length) return quiet(v, t("settings.secrets.noGrants"));
  return chips(idOf(x, "grants"), grants.map((g, i) => ({ key: String(i), label: grantLabel(g, v.home), mono: true, tip: grantTip(g) })), {
    onRemove: st.busy ? undefined : (i, _e, cx) => act(v, key, () => v.sec.grantRevoke(grants[Number(i)].id), cx),
    width: FIELD_W,
  }, tk);
}

const editingValue = (v, x) => v.st.editing === x.name && Boolean(v.st.inputs.value);

function readableBody(v, x) {
  const { t, tk } = v;
  return v_flex().px(12).border_t_1().border_color(v.c.lineSoft)
    .child(settingRow(t("settings.secrets.env"), t("settings.secrets.envSub"), staticField(idOf(x, "env"), x.name, { mono: true, width: FIELD_W }, tk), tk))
    .child(settingRow(t("settings.secrets.value"), t(editingValue(v, x) ? "settings.secrets.newValueSub" : "settings.secrets.valueSub"), withErr(v, valueControl(v, x), [keyOf(x, "value"), keyOf(x, "show")]), tk))
    .child(settingRow(t("settings.secrets.projects"), t("settings.secrets.projectsSub"), withErr(v, projectsControl(v, x), [keyOf(x, "projects")]), tk))
    .child(settingRow(t("settings.secrets.grants"), t("settings.secrets.grantsSub"), withErr(v, grantsControl(v, x), [keyOf(x, "grants")]), tk).border_b_0());
}

function againControl(v, x) {
  const { t, tk, st } = v;
  if (st.busy === keyOf(x, "value")) return quiet(v, t(WAITING));
  if (!st.inputs.value) {
    return button(idOf(x, "again-open"), t("settings.secrets.change"), { enabled: !st.busy, onClick: (_e, cx) => openValue(v, x, cx) }, tk);
  }
  return h_flex().gap(8).items_center()
    .child(textInput(idOf(x, "again"), st.inputs.value, { focused: true, mono: true, width: VALUE_W }, tk))
    .child(button(idOf(x, "again-save"), t("settings.secrets.save"), { primary: true, enabled: !st.busy, onClick: (_e, cx) => saveValue(v, x, cx) }, tk));
}

function unreadableBody(v, x) {
  const { t, tk, c } = v;
  return v_flex().px(12).border_t_1().border_color(c.lineSoft)
    .child(div().py(8).text_size(12).line_height("16px").text_color(c.fg2).whitespace_normal().child(t("settings.secrets.unreadableBody")))
    .child(settingRow(t("settings.secrets.value"), t("settings.secrets.newValueSub"), withErr(v, againControl(v, x), [keyOf(x, "value")]), tk).border_b_0());
}

export function secretCard(v, x) {
  const { tk, c, st } = v;
  const open = st.open === x.name;
  const removeErr = errorOf(v, st.err[keyOf(x, "remove")]);
  const card = v_flex().mb(8).rounded(tk.size.r).border_1().border_color(c.line).child(head(v, x, open));
  if (!open) return card;
  return card
    .when(Boolean(removeErr.text), (s) => s.child(div().px(12).pb(4).flex().justify_end().child(errorLine(c, removeErr.text, removeErr.color))))
    .child(x.unreadable ? unreadableBody(v, x) : readableBody(v, x));
}

export function badRow(v, x) {
  const { t, tk, c } = v;
  return h_flex().id(idOf(x)).mb(8).h(tk.size.row + HEAD_EXTRA).flex_none().px(8).gap(8).items_center()
    .rounded(tk.size.r).border_1().border_color(c.line)
    .child(div().size(tk.size.icon).flex_none())
    .child(div().flex_1().min_w(0).truncate().font_family(tk.font.mono).text_size(12).text_color(c.fg3).child(x.name))
    .child(div().flex_none().text_size(11).text_color(c.fg3).child(t("settings.secrets.badName")));
}
