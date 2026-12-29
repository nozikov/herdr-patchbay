import { div } from "gpui-kit";
import { v_flex, h_flex, InputState } from "gpui-base";
import { errorLine, withError } from "./settings-error.js";
import { firstMessageRows } from "./settings-trackers-first.js";
import { segmented, chips, textInput, staticField, settingRow, sectionHeading, sectionNote, button } from "./controls.js";

const STATE_GAP = 6;
export const REPOS_WIDTH = 340;
const URL_WIDTH = 200, STATE_WIDTH = 132, TOKEN_WIDTH = 288, BTN_WIDTH = 116;
const FRESH = [7, 14, 30], REFRESH = [5, 15, 0];
export const ACCOUNTS = ["jira", "gitlab"];

const withErr = (v, control, key) => withError(control, key && v.st.err[key] ? v.t(v.st.err[key]) : null, v.c);

export function stateText(v, a) {
  const { t, st, tr } = v;
  const s = v.tasks?.sources?.[a];
  const off = { on: false, text: t("settings.trackers.state.off") };
  if (!tr[a].url) return off;
  if (s) {
    if (!s.connected) return off;
    if (s.error != null) return { on: true, bad: true, text: t("settings.trackers.state.error", { error: String(s.error) }) };
    return { on: true, text: t("settings.trackers.state.on") };
  }
  return st.has[a] ? { on: false, dim: true, text: t("settings.trackers.state.checking") } : off;
}

const dotColor = (c, on, bad) => {
  if (bad) return c.wait;
  return on ? c.done : c.fg3;
};
const textColor = (c, s) => {
  if (s.bad) return c.wait;
  return s.dim ? c.fg3 : c.fg2;
};

const dot = (v, s) => {
  const { c } = v, LED = v.tk.size.led;
  return div().size(LED).flex_none().rounded(LED / 2).border_1()
    .border_color(dotColor(c, s.on, s.bad)).when(s.on, (x) => x.bg(s.bad ? c.wait : c.done));
};
function stateBox(v, s, id, width = STATE_WIDTH) {
  const { c } = v;
  return h_flex().id(id).w(width).flex_none().gap(STATE_GAP).items_center().text_size(12)
    .text_color(textColor(c, s)).child(dot(v, s))
    .child(div().flex_1().min_w(0).truncate().child(s.text));
}

function tokenField(v, a) {
  const { t, tk, st, inp } = v;
  return withErr(v, h_flex().gap(8).items_center()
    .child(textInput(`pb-tr-${a}-field`, inp.token, { focused: true, mono: true, width: TOKEN_WIDTH }, tk))
    .child(button(`pb-tr-${a}-save`, t("settings.trackers.save"), { primary: true, onClick: (_e, cx) => st.act.save(a, cx) }, tk))
    .child(button(`pb-tr-${a}-cancel`, t("settings.trackers.cancel"), { ghost: true, onClick: (_e, cx) => {
      v.closeToken(); st.editing = null; cx.notify();
    } }, tk)), null);
}

function openToken(v, a, cx) {
  const { t, st, inp } = v;
  v.closeToken();
  const f = InputState.new({ value: "", placeholder: t("settings.trackers.tokenHint") });
  f.set_masked(true);
  f.on("submit", (_e2, cx2) => st.act.save(a, cx2));
  inp.token = f;
  st.editing = a; st.err[`${a}Url`] = null;
  f.focus();
  cx.notify();
}

function addressControl(v, a) {
  const { t, tk, st, inp, tr } = v;
  const s = stateText(v, a);
  const connected = Boolean(tr[a].url) && st.has[a] === true;
  return withErr(v, h_flex().gap(12).items_center()
    .child(textInput(`pb-tr-${a}-url`, inp[`${a}Url`], { focused: Boolean(st.focus[`${a}Url`]), mono: true, width: URL_WIDTH }, tk))
    .child(stateBox(v, s, `pb-tr-${a}-state`))
    .child(div().w(BTN_WIDTH).flex_none().flex().justify_end().child(button(`pb-tr-${a}-token`, t(connected ? "settings.trackers.change" : "settings.trackers.connect"), {
      primary: !connected,
      onClick: (_e, cx) => openToken(v, a, cx),
    }, tk))), `${a}Url`);
}

export function sourceRow(v, a) {
  const { t, tk, st, inp } = v;
  const control = st.editing === a && inp.token ? tokenField(v, a) : addressControl(v, a);
  return settingRow(t(`settings.trackers.${a}.name`), t(`settings.trackers.${a}.sub`), control, tk, `settings.trackers.${a}.name`);
}

function githubRow(v) {
  const { t, tk } = v;
  const gh = v.tasks?.sources?.github;
  return settingRow(t("settings.trackers.github.name"), t("settings.trackers.github.sub"), h_flex().gap(12).items_center()
    .child(staticField("pb-tr-github-url", "github.com", { mono: true, width: URL_WIDTH }, tk))
    .child(stateBox(v, { on: gh?.connected === true, text: t(gh?.connected === true ? "settings.trackers.state.gh" : "settings.trackers.state.noGh") },
      "pb-tr-github-state", STATE_WIDTH + 12 + BTN_WIDTH)), tk, "settings.trackers.github.name");
}

function reposField(v) {
  const { t, c, tk, st, inp, tr } = v;
  return v_flex().items_end().gap(4)
    .child(chips("pb-tr-repos", tr.reviewRepos.map((x) => ({ key: x, label: x, mono: true })), {
      onRemove: (key, _e, cx) => v.write(["trackers", "reviewRepos"], tr.reviewRepos.filter((x) => x !== key), cx),
      onAdd: st.adding ? undefined : (_e, cx) => { st.adding = true; st.err.repo = null; inp.repo.focus(); cx.notify(); },
      width: REPOS_WIDTH,
    }, tk))
    .when(st.adding, (x) => x.child(textInput("pb-tr-repo-new", inp.repo, { focused: true, mono: true, width: REPOS_WIDTH }, tk)))
    .when(Boolean(st.err.repo), (x) => x.child(errorLine(c, st.err.repo ? t(st.err.repo) : null)));
}

function numberChoice(v, id, [values, label], value, key) {
  return segmented(id, values.map((n) => [n, label(n)]), value, (n, _e, cx) => v.write(["trackers", key], n, cx), v.tk);
}

export function trackersPage(v) {
  const { t, tk, tr } = v;
  return [
    sectionHeading(t("settings.trackers.sources"), tk, { first: true }),
    sectionNote(t("settings.trackers.note"), tk),
    sourceRow(v, "jira"), sourceRow(v, "gitlab"), githubRow(v),
    sectionHeading(t("settings.trackers.board"), tk),
    settingRow(t("settings.trackers.repos"), t("settings.trackers.repos.sub"), reposField(v), tk, "settings.trackers.repos"),
    settingRow(t("settings.trackers.fresh"), t("settings.trackers.fresh.sub"),
      numberChoice(v, "pb-tr-fresh", [FRESH, (n) => t("settings.trackers.days", { n })], tr.freshDays, "freshDays"), tk, "settings.trackers.fresh"),
    settingRow(t("settings.trackers.refresh"), t("settings.trackers.refresh.sub"),
      numberChoice(v, "pb-tr-refresh", [REFRESH, (n) => t(n === 0 ? "settings.trackers.manual" : "settings.trackers.min", { n })], tr.refresh, "refresh"), tk, "settings.trackers.refresh"),
    ...firstMessageRows(v, REPOS_WIDTH),
  ];
}
