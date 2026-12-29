import { v_flex, h_flex, InputState } from "gpui-base";
import { errorLine } from "./settings-error.js";
import { button, settingRow, textInput } from "./controls.js";
import { addProblem } from "../lib/secrets-page.js";
import { FIELD_W, act, errorOf, maskedField, projectPicker, quiet, releaseField, withErr } from "./settings-secrets-act.js";

const ADD = "add";
const NAME = "add:name";
const VALUE = "add:value";
const NAME_PROBLEM = Object.freeze({ invalid: "badName", exists: "exists" });

const valueField = (v) => maskedField(v.t("settings.secrets.valueHint"), (cx) => v.st.act?.add?.(cx));

export function dropForm(st) {
  const f = st.form;
  if (!f) return;
  releaseField(f.name);
  releaseField(f.value);
  st.form = null;
}

export function openForm(v, cx) {
  const { st } = v;
  if (st.busy) return;
  dropForm(st);
  const name = InputState.new({ value: "", placeholder: v.t("settings.secrets.nameHint") });
  name.on("submit", (_e, cx2) => st.act?.add?.(cx2));
  st.form = { name, value: valueField(v), projects: [], list: false };
  for (const k of [ADD, NAME, VALUE]) st.err[k] = null;
  name.focus();
  cx.notify();
}

export function submitForm(v, cx) {
  const { st, sec } = v;
  const form = st.form;
  if (!form || st.busy) return;
  const name = form.name.value().trim();
  st.err[NAME] = NAME_PROBLEM[addProblem(name, st.secrets ?? [], st.vars ?? [])] ?? null;
  const f = form.value;
  const value = f.value();
  st.err[VALUE] = value ? null : "empty";
  if (st.err[NAME] || st.err[VALUE]) { cx.notify(); return; }
  const projects = [...form.projects];
  act(v, ADD, () => sec.secretAdd(name, value, projects), cx, {
    release: (ok) => {
      releaseField(f);
      if (st.form !== form) return;
      if (ok) dropForm(st);
      else form.value = valueField(v);
    },
  });
}

function buttons(v) {
  const { t, tk, st } = v;
  if (st.busy === ADD) return quiet(v, t("settings.secrets.waiting"));
  return h_flex().gap(4)
    .child(button("pb-sec-new-add", t("settings.secrets.addBtn"), { primary: true, enabled: !st.busy, onClick: (_e, cx) => submitForm(v, cx) }, tk))
    .child(button("pb-sec-new-cancel", t("settings.secrets.cancel"), { ghost: true, enabled: !st.busy, onClick: (_e, cx) => { dropForm(st); cx.notify(); } }, tk));
}

export function addForm(v) {
  const { t, tk, c, st } = v;
  const form = st.form;
  const e = errorOf(v, st.err[ADD]);
  const picker = projectPicker(v, "pb-sec-new", { ids: form.projects, open: form.list,
    toggle: (on, cx) => { form.list = on; cx.notify(); },
    change: (ids, cx) => { form.projects = ids; cx.notify(); } });
  return v_flex().mt(8).px(12).py(4).rounded(tk.size.r).border_1().border_color(c.line)
    .child(settingRow(t("settings.secrets.env"), t("settings.secrets.envSub"),
      withErr(v, textInput("pb-sec-new-name", form.name, { mono: true, width: FIELD_W }, tk), [NAME]), tk))
    .child(settingRow(t("settings.secrets.value"), t("settings.secrets.newValueSub"),
      withErr(v, textInput("pb-sec-new-value", form.value, { mono: true, width: FIELD_W }, tk), [VALUE]), tk))
    .child(settingRow(t("settings.secrets.projects"), t("settings.secrets.projectsSub"), picker, tk))
    .child(v_flex().py(8).gap(2).child(buttons(v)).when(Boolean(e.text), (s) => s.child(errorLine(c, e.text, e.color))));
}
