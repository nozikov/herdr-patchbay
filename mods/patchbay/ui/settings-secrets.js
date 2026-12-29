import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import { groupHead, viewTabs } from "./kit.js";
import { button, iconButton, sectionNote } from "./controls.js";
import { validName } from "../lib/secrets-page.js";
import { dropValue, forget, load, redrawAfter } from "./settings-secrets-act.js";
import { badRow, secretCard, saveValue } from "./settings-secrets-card.js";
import { journalTab, loadJournal } from "./settings-secrets-journal.js";
import { varsTab } from "./settings-secrets-vars.js";
import { dropVarForm, loadVars, submitVar } from "./settings-secrets-vars-act.js";
import { addForm, dropForm, openForm, submitForm } from "./settings-secrets-form.js";
import { markOf } from "../lib/world-mark.js";

const TABS = ["list", "vars", "journal"];
const GROUP_GAP = 4;

function pageContext(ctx) {
  const { t, tk, state: st, config } = ctx;
  const projects = (config?.worlds ?? []).flatMap((w) => w.projects.map((p) => ({ id: p.id, name: p.name, ...markOf(w) })));
  return { ctx, t, tk, c: tk.color, st, sec: ctx.secrets, home: ctx.home, lang: config?.language ?? "en", now: Date.now(), projects };
}

function dropTyped(st) {
  forget(st);
  dropValue(st);
  dropForm(st);
  dropVarForm(st);
  st.copied = null;
}

const LOADERS = { list: load, vars: loadVars, journal: loadJournal };

function tabs(v) {
  const { t, tk, st } = v;
  const items = TABS.map((id) => ({ id, label: t(`settings.secrets.tab.${id}`) }));
  return div().mb(12).child(viewTabs("pb-sec-tabs", items, st.tab, (id, _e, cx) => {
    if (id === st.tab || st.busy) return;
    dropTyped(st);
    st.tab = id;
    redrawAfter(cx, () => LOADERS[id](st, v.sec));
    cx.notify();
  }, tk));
}

const addRow = (v) => h_flex().child(button("pb-sec-add", v.t("settings.secrets.add"), { enabled: !v.st.busy, onClick: (_e, cx) => openForm(v, cx) }, v.tk));

const refresh = (v, reload = load) => iconButton("pb-sec-refresh", "refresh", { tip: v.t("settings.secrets.refresh"), enabled: !v.st.busy,
  onClick: (_e, cx) => redrawAfter(cx, () => reload(v.st, v.sec)) }, v.tk);

const stateKey = (error) => `settings.secrets.state.${error}`;
const varsStateKey = (error) => (error === "failed" ? "settings.secrets.vars.state.failed" : stateKey(error));

const problemRow = (v, noteKey, reload) => h_flex().mb(8).gap(8).items_center()
  .child(div().flex_1().min_w(0).child(sectionNote(v.t(noteKey), v.tk).mb(0)))
  .child(refresh(v, reload));

function listTab(v) {
  const { t, tk, st } = v;
  if (st.loading) return [sectionNote(t("settings.secrets.loading"), tk)];
  if (st.error) return [problemRow(v, stateKey(st.error), load)];
  const list = (st.secrets ?? []).map((x, index) => ({ ...x, index }));
  return [
    sectionNote(t("settings.secrets.lead"), tk),
    h_flex().mt(GROUP_GAP).mb(8).gap(8).items_center()
      .child(div().flex_1().min_w(0).child(groupHead(t("settings.secrets.thisMac"), { count: list.length, meta: t("settings.secrets.keychain") }, tk)))
      .child(refresh(v)),
    ...(list.length ? list.map((x) => (validName(x.name) ? secretCard(v, x) : badRow(v, x))) : [sectionNote(t("settings.secrets.empty"), tk)]),
    st.form ? addForm(v) : addRow(v),
  ];
}

export const secrets = {
  id: "secrets",
  title: (t) => t("settings.section.secrets"),

  init(ctx, cx) {
    const st = ctx.state;
    Object.assign(st, { tab: "list", loading: true, secrets: null, error: null, open: null, shown: null, busy: null, err: {},
      vars: null, varsOff: false, vloading: false, verror: null, varForm: null, copied: null, copiedAt: 0,
      journal: null, jloading: false, jerror: null,
      form: null, confirm: null, list: null, widen: null, editing: null, epoch: 0, closed: false, inputs: {} });
    const sec = ctx.secrets;
    Promise.resolve().then(() => sec?.sweepValueFiles?.()).catch(() => {});
    load(st, sec, { first: true }).then(() => cx?.notify?.());
  },

  render(ctx) {
    const v = pageContext(ctx);
    const { st } = v;
    st.act = {
      add: (cx) => submitForm(v, cx),
      addVar: (cx) => submitVar(v, cx),
      value: (cx) => {
        const x = (st.secrets ?? []).map((s, index) => ({ ...s, index })).find((s) => s.name === st.editing);
        if (x) saveValue(v, x, cx);
      },
    };
    const body = { list: listTab, vars: (x) => varsTab(x, () => problemRow(x, varsStateKey(x.st.verror), loadVars)), journal: journalTab };
    return [tabs(v), ...body[st.tab](v)];
  },

  leave(ctx, { closing = false } = {}) {
    const st = ctx.state;
    if (closing) st.closed = true;
    dropTyped(st);
    st.open = null;
  },
};
