import { div } from "gpui-kit";
import { v_flex, h_flex, InputState } from "gpui-base";
import { withError } from "./settings-error.js";
import { chips, select } from "./controls.js";
import { markOf } from "../lib/world-mark.js";

export const FIELD_W = 240;
const FAILED = { error: "failed" };
const CALM = new Set(["cancelled"]);
const RELOAD_ON = new Set(["unknown", "off"]);
const SECTION_PROBLEMS = new Set(["noIssuer", "notRunning", "otherBuild", "testMode"]);
const released = new WeakSet();

export const problemOf = (r) => (SECTION_PROBLEMS.has(r?.error) ? r.error : "failed");

export function releaseField(f) {
  if (!f || released.has(f)) return;
  released.add(f);
  try { f.set_value(""); } catch {}
  try { f.release(); } catch {}
}

export function maskedField(placeholder, onSubmit) {
  const f = InputState.new({ value: "", placeholder });
  f.set_masked(true);
  f.on("submit", (_e, cx) => onSubmit(cx));
  return f;
}

export function dropValue(st) {
  releaseField(st.inputs?.value);
  if (st.inputs) delete st.inputs.value;
  st.editing = null;
}

export function forget(st) {
  st.epoch = (st.epoch ?? 0) + 1;
  st.shown = null;
  st.confirm = null;
  st.list = null;
  st.widen = null;
  for (const k of Object.keys(st.err ?? {})) if (k !== st.busy) delete st.err[k];
}

const NAMED = ["open", "confirm", "widen", "list"];

function prune(st, secrets) {
  const readable = new Set(secrets.filter((x) => !x.unreadable).map((x) => x.name));
  const names = new Set(secrets.map((x) => x.name));
  if (st.shown && !readable.has(st.shown.name)) st.shown = null;
  for (const k of NAMED) if (st[k] != null && !names.has(st[k])) st[k] = null;
  if (st.editing != null && !names.has(st.editing)) dropValue(st);
}

export function load(st, sec, { first = false } = {}) {
  if (first) st.loading = true;
  const seq = (st.loads ?? 0) + 1;
  st.loads = seq;
  const ask = async () => {
    if (!sec || !(await sec.hasIssuer())) return { error: "noIssuer" };
    return sec.secretsList();
  };
  return ask().catch(() => FAILED).then((r) => {
    if (st.loads !== seq) return;
    st.loading = false;
    if (Array.isArray(r?.secrets)) { st.secrets = r.secrets; st.error = null; prune(st, r.secrets); }
    else st.error = problemOf(r);
  });
}

export function redrawAfter(cx, run) {
  cx.spawn(async (cx2) => {
    await run();
    cx2.notify();
  });
}

function settle(release, ok, fresh, st) {
  try { release?.(ok, fresh); } catch {} finally { st.busy = null; }
}

export function act(v, key, call, cx, { after, release, reload = true } = {}) {
  const { st } = v;
  if (st.busy) return;
  st.busy = key;
  st.err[key] = null;
  const epoch = st.epoch;
  cx.notify();
  cx.spawn(async (cx2) => {
    let r;
    try { r = await call(); } catch { r = FAILED; }
    const fresh = st.epoch === epoch && !st.closed;
    const ok = !r?.error;
    settle(release, ok, fresh, st);
    if (fresh && ok) after?.(r);
    if (fresh && !ok) st.err[key] = r.error;
    const reloadWith = typeof reload === "function" ? reload : load;
    if ((reload && ok) || (!ok && RELOAD_ON.has(r.error))) await reloadWith(st, v.sec);
    cx2.notify();
  });
}

export const quiet = (v, text) => div().flex_none().text_size(12).text_color(v.c.fg3).whitespace_nowrap().child(text);

export const secretErrKey = (code) => `settings.secrets.err.${code}`;

export const errorOf = (v, code, keyOf = secretErrKey) => ({ text: code ? v.t(keyOf(code)) : null, color: CALM.has(code) ? v.c.fg3 : v.c.wait });

export function withErr(v, control, keys, keyOf = secretErrKey) {
  const e = errorOf(v, keys.map((k) => v.st.err[k]).find(Boolean) ?? null, keyOf);
  return withError(control, e.text, v.c, e.color);
}

export const projectName = (v, id) => v.projects.find((p) => p.id === id)?.name || id;

export function projectPicker(v, id, o) {
  const { t, tk, st } = v;
  const remaining = v.projects.filter((p) => !o.ids.includes(p.id));
  const free = !st.busy;
  return v_flex().flex_none().items_end().gap(4)
    .child(h_flex().gap(8).items_center()
      .when(!o.ids.length, (s) => s.child(div().text_size(11).text_color(v.c.fg3).child(t("settings.secrets.allProjects"))))
      .child(chips(`${id}-projects`, o.ids.map((p, i) => ({ key: String(i), label: projectName(v, p) })), {
        onRemove: free ? (i, _e, cx) => o.change(o.ids.filter((_x, j) => String(j) !== i), cx) : undefined,
        onAdd: free && !o.open && remaining.length ? (_e, cx) => o.toggle(true, cx) : undefined,
        width: o.ids.length ? FIELD_W : undefined,
      }, tk)))
    .when(o.open, (s) => s.child(select(`${id}-pick`, {
      value: null, open: true, width: FIELD_W, placeholder: t("settings.secrets.pick"),
      options: remaining.map((p) => ({ value: String(v.projects.indexOf(p)), label: p.name || p.id, ...markOf(p) })),
      onToggle: (_e, cx) => o.toggle(false, cx),
      onPick: (i, _e, cx) => { o.toggle(false, cx); o.change([...o.ids, v.projects[Number(i)].id], cx); },
    }, tk)));
}
