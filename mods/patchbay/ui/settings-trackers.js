import { InputState } from "gpui-base";
import { resetSection } from "../lib/settings.js";
import { editConfig } from "../lib/json-edit.js";
import { addressOf } from "../lib/config.js";
import { validRepoEntry } from "../lib/tracker-base.js";
import { FIRST_MESSAGE_KEYS } from "../lib/trackers.js";
import { trackersPage, ACCOUNTS } from "./settings-trackers-rows.js";
import { firstInputKey, syncFirstInputs, saveFirstMessage } from "./settings-trackers-first.js";

function dropTokenField(inputs) {
  const f = inputs?.token;
  if (!f) return;
  try { f.set_value(""); } catch {}
  try { f.release(); } catch {}
  delete inputs.token;
}

function pageContext(ctx) {
  const { t, tk, state: st, config } = ctx;
  const v = { ctx, t, tk, c: tk.color, st, inp: st.inputs, tr: config.trackers, tasks: ctx.tasksState?.() ?? null };
  v.write = (path, value, cx, after) => ctx.save((raw) => editConfig(raw, path, value), cx).then((r) => {
    if (r?.ok) { after?.(); cx.notify(); }
    return r;
  });
  v.refresh = () => ctx.askRefresh?.();
  v.closeToken = () => dropTokenField(v.inp);
  return v;
}

function address(v, a, cx) {
  const { st, inp, tr } = v;
  const k = `${a}Url`, text = inp[k].value().trim();
  if (st.closed) return;
  const lastWritten = k in st.written ? st.written[k] : tr[a].url ?? null;
  const put = (value) => {
    st.written[k] = value;
    v.write(["trackers", a, "url"], value ?? undefined, cx, v.refresh).then((r) => { if (!r?.ok) delete st.written[k]; });
  };
  if (text === "") {
    st.err[k] = null;
    if (lastWritten !== null) put(null);
    return;
  }
  const ok = addressOf(text);
  if (ok === null) { st.err[k] = "settings.trackers.err.address"; cx.notify(); return; }
  st.err[k] = null;
  inp[k].set_value(ok);
  if (ok !== lastWritten) put(ok);
  else cx.notify();
}

function addRepo(v, cx) {
  const { st, inp, tr } = v;
  const text = inp.repo.value().trim();
  if (text === "") { st.adding = false; st.err.repo = null; cx.notify(); return; }
  if (!validRepoEntry(text)) {
    st.err.repo = "settings.trackers.err.repo"; cx.notify(); return;
  }
  st.err.repo = null;
  const list = tr.reviewRepos;
  if (list.includes(text)) { inp.repo.set_value(""); st.adding = false; cx.notify(); return; }
  v.write(["trackers", "reviewRepos"], [...list, text], cx, () => { inp.repo.set_value(""); st.adding = false; });
}

function saveToken(v, a, cx) {
  const { ctx, st, inp } = v;
  const f = inp.token;
  if (!f || st.saving) return;
  const token = f.value();
  st.saving = true;
  cx.spawn(async (cx2) => {
    let r;
    try { r = await ctx.tokens.save(a, token); } catch { r = { ok: false, error: "failed" }; }
    v.closeToken();
    st.saving = false;
    st.editing = null;
    if (r?.ok) {
      st.err[`${a}Url`] = null; st.has[a] = true;
      v.refresh();
    } else st.err[`${a}Url`] = r?.error === "bad-token" ? "settings.trackers.err.token" : "settings.trackers.err.keychain";
    cx2.notify();
  });
}

export const trackers = {
  id: "trackers",
  title: (t) => t("settings.section.trackers"),

  init(ctx, cx) {
    const st = ctx.state;
    Object.assign(st, { editing: null, adding: false, closed: false, written: {}, err: {}, focus: {}, has: {}, saving: false });
    st.inputs = {};
    for (const a of ACCOUNTS) {
      const k = `${a}Url`;
      const s = InputState.new({ value: "", placeholder: "https://" });
      s.on("submit", (_e, cx2) => st.act?.[k]?.(cx2));
      s.on("focus", (_e, cx2) => { st.focus[k] = true; cx2.notify(); });
      s.on("blur", (_e, cx2) => { st.focus[k] = false; st.act?.[k]?.(cx2); cx2.notify(); });
      st.inputs[k] = s;
    }
    const repo = InputState.new({ value: "", placeholder: "gitlab:group/project" });
    repo.on("submit", (_e, cx2) => st.act?.repo?.(cx2));
    repo.on("blur", (_e, cx2) => {
      if (st.adding && repo.value().trim() === "") { st.adding = false; st.err.repo = null; }
      cx2.notify();
    });
    st.inputs.repo = repo;
    for (const k of FIRST_MESSAGE_KEYS) {
      const key = firstInputKey(k);
      const f = InputState.new({ value: "", placeholder: ctx.t("settings.trackers.first.empty") });
      f.on("focus", (_e, cx2) => { st.focus[key] = true; cx2.notify(); });
      f.on("submit", (_e, cx2) => st.act?.[key]?.(cx2));
      f.on("blur", (_e, cx2) => { st.focus[key] = false; st.act?.[key]?.(cx2); cx2.notify(); });
      st.inputs[key] = f;
    }
    for (const a of ACCOUNTS) {
      Promise.resolve(ctx.tokens?.has(a)).then((v) => { st.has[a] = v === true; cx?.notify?.(); }, () => {});
    }
  },

  render(ctx) {
    const v = pageContext(ctx);
    const { st, inp, tr } = v;
    for (const a of ACCOUNTS) {
      const k = `${a}Url`, url = tr[a].url ?? "";
      if (!st.focus[k] && !st.err[k] && inp[k].value() !== url) inp[k].set_value(url);
    }
    syncFirstInputs(v);
    st.act = {
      jiraUrl: (cx) => address(v, "jira", cx),
      gitlabUrl: (cx) => address(v, "gitlab", cx),
      repo: (cx) => addRepo(v, cx),
      save: (a, cx) => saveToken(v, a, cx),
      ...Object.fromEntries(FIRST_MESSAGE_KEYS.map((k) => [firstInputKey(k), (cx) => saveFirstMessage(v, k, cx)])),
    };
    return trackersPage(v);
  },

  leave(ctx, { closing = false } = {}) {
    const st = ctx.state;
    if (closing) st.closed = true;
    dropTokenField(st.inputs);
    st.editing = null;
  },

  reset: (raw) => resetSection(raw, "trackers"),
};
