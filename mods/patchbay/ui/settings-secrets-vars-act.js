import { InputState } from "gpui-base";
import { varNameProblem, varValueProblem } from "../lib/secrets-page.js";
import { act, problemOf, releaseField } from "./settings-secrets-act.js";

export const COPIED_MS = 2500;
export const ADD_KEY = "var:add";
export const NAME_KEY = "var:name";
export const VALUE_KEY = "var:value";
const KEY = "settings.secrets.vars.";
const FAILED = { error: "failed" };
const VAR_CODES = new Set(["exists", "unknown", "invalid", "off", "noSecret", "oneLine", "tooLong", "store"]);

export const busyKey = (index, part) => `var:${index}:${part}`;
export const varErrKey = (code) => (VAR_CODES.has(code) ? `${KEY}err.${code}` : `settings.secrets.err.${code}`);
export const isCopied = (v, x) => v.st.copied === x.name && v.now - (v.st.copiedAt ?? 0) < COPIED_MS;

const readVars = async (sec) => (sec && (await sec.hasIssuer()) ? sec.varsList() : { error: "noIssuer" });

const ROW_ERROR = /^var:-?\d+:/;
const namesOf = (vars) => (vars ?? []).map((x) => x.name).join(",");

function forgetRowErrors(st, vars) {
  if (namesOf(st.vars) === namesOf(vars)) return;
  for (const k of Object.keys(st.err ?? {})) if (ROW_ERROR.test(k) && k !== st.varForm?.key) delete st.err[k];
}

export function loadVars(st, sec) {
  if (st.vars == null) st.vloading = true;
  const seq = (st.vloads ?? 0) + 1;
  st.vloads = seq;
  return readVars(sec).catch(() => FAILED).then((r) => {
    if (st.vloads !== seq) return;
    st.vloading = false;
    if (!Array.isArray(r?.vars)) { st.verror = problemOf(r); return; }
    forgetRowErrors(st, r.vars);
    if (r.off && st.varForm?.editing) dropVarForm(st);
    Object.assign(st, { vars: r.vars, varsOff: r.off === true, verror: null });
  });
}

export function dropVarForm(st) {
  const f = st.varForm;
  if (!f) return;
  releaseField(f.name);
  releaseField(f.value);
  st.varForm = null;
}

const indexOf = (st, name) => (st.vars ?? []).findIndex((x) => x.name === name);
export const formKey = (st, editing) => (editing ? busyKey(indexOf(st, editing), "save") : ADD_KEY);

export function openVarForm(v, cx, x = null) {
  const { st, t } = v;
  if (st.busy) return;
  dropVarForm(st);
  const name = InputState.new({ value: x?.name ?? "", placeholder: t("settings.secrets.nameHint") });
  const value = InputState.new({ value: x?.value ?? "", placeholder: t(`${KEY}valueHint`) });
  for (const f of [name, value]) f.on("submit", (_e, cx2) => st.act?.addVar?.(cx2));
  const editing = x?.name ?? null;
  st.varForm = { name, value, editing, key: formKey(st, editing) };
  for (const k of [ADD_KEY, NAME_KEY, VALUE_KEY, st.varForm.key]) st.err[k] = null;
  (x ? value : name).focus();
  cx.notify();
}

export function submitVar(v, cx) {
  const { st, sec } = v;
  const form = st.varForm;
  if (!form || st.busy) return;
  const name = form.editing ?? form.name.value().trim();
  const value = form.value.value();
  st.err[NAME_KEY] = form.editing ? null : varNameProblem(name, st.vars ?? [], st.secrets ?? []);
  st.err[VALUE_KEY] = varValueProblem(value);
  if (st.err[NAME_KEY] || st.err[VALUE_KEY]) { cx.notify(); return; }
  const call = form.editing ? () => sec.varSet(name, value) : () => sec.varAdd(name, value);
  act(v, form.key, call, cx, { reload: loadVars, release: (ok) => { if (ok && st.varForm === form) dropVarForm(st); } });
}

export function removeVar(v, x, index, cx) {
  act(v, busyKey(index, "remove"), () => v.sec.varRemove(x.name), cx, { reload: loadVars });
}

export function copyVar(v, x, cx) {
  cx.write_to_clipboard(x.value);
  Object.assign(v.st, { copied: x.name, copiedAt: Date.now() });
  cx.notify();
  cx.timer.after(COPIED_MS, (cx2) => cx2.notify());
}
