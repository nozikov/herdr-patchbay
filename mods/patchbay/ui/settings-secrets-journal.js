import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { groupHead } from "./kit.js";
import { sectionNote } from "./controls.js";
import { JOURNAL_LIMIT, journalDays } from "../lib/secrets-page.js";
import { dayWord } from "../lib/status-days.js";
import { formatClock } from "../lib/i18n.js";
import { problemOf, projectName } from "./settings-secrets-act.js";

const COLUMN = Object.freeze({ time: 48, secret: 136, command: 160, where: 112, result: 72 });
const TEXT = Object.freeze({ mono: 11, result: 12 });
const WEIGHT = Object.freeze({ denied: 600, given: 400 });
const WORD = new Map([["denied", "denied"], ["moved", "moved"], ["adopted", "adopted"], ["changed", "changed"], ["added", "added"], ["removed", "removed"],
  ["moved-variable", "movedVariable"], ["adopted-variable", "adoptedVariable"]]);
const REASONS = new Set(["denied", "timeout", "no-ui", "out-of-scope", "unknown", "unreadable"]);
const FAILED = { error: "failed" };
const FIRST_GAP = 4;
const DAY_GAP = 16;

export function loadJournal(st, sec) {
  st.jloading = true;
  const seq = (st.jloads ?? 0) + 1;
  st.jloads = seq;
  const ask = async () => {
    if (!sec || !(await sec.hasIssuer())) return { error: "noIssuer" };
    return sec.secretsJournal(JOURNAL_LIMIT);
  };
  return ask().catch(() => FAILED).then((r) => {
    if (st.jloads !== seq) return;
    st.jloading = false;
    if (Array.isArray(r?.lines)) { st.journal = r.lines; st.jerror = null; }
    else st.jerror = problemOf(r);
  });
}

const reasonTip = (v, row) => v.t(`settings.secrets.journal.reason.${REASONS.has(row.reason) ? row.reason : "other"}`);

const whereOf = (v, row) => (row.project ? projectName(v, row.project) : v.t("settings.secrets.journal.outside"));

const resultWord = (result) => WORD.get(result) ?? "given";

function resultCell(v, row, index) {
  const denied = row.result === "denied";
  const c = v.c;
  return div().id(`pb-sec-j-${index}-result`).w(COLUMN.result).flex_none().flex().justify_end().whitespace_nowrap().text_size(TEXT.result)
    .font_weight(denied ? WEIGHT.denied : WEIGHT.given).text_color(denied ? c.fg : c.fg3)
    .when(denied, (s) => s.tooltip(reasonTip(v, row)))
    .child(v.t(`settings.secrets.journal.${resultWord(row.result)}`));
}

function journalRow(v, row, index) {
  const { c, tk } = v;
  const mono = (el) => el.font_family(tk.font.mono).text_size(TEXT.mono);
  return h_flex().id(`pb-sec-j-${index}`).h(tk.size.row).flex_none().gap(8).items_center()
    .child(mono(div().w(COLUMN.time).flex_none().text_color(c.fg3)).child(formatClock(row.at)))
    .child(mono(div().w(COLUMN.secret).flex_none().truncate()).child(row.name))
    .child(mono(div().id(`pb-sec-j-${index}-cmd`).flex_1().min_w(COLUMN.command).truncate().text_color(c.fg2)).tooltip(row.command).child(row.command))
    .child(div().w(COLUMN.where).flex_none().truncate().text_size(TEXT.mono).text_color(c.fg3).child(whereOf(v, row)))
    .child(resultCell(v, row, index));
}

function dayBlock(v, day, first, offset) {
  return [
    div().mt(first ? FIRST_GAP : DAY_GAP).mb(4).child(groupHead(dayWord(v.t, day.day, day.rows[0].at), { count: day.rows.length }, v.tk)),
    ...day.rows.map((row, i) => journalRow(v, row, offset + i)),
  ];
}

function rowsOf(v, lines) {
  let offset = 0;
  return journalDays(lines, v.now).flatMap((day, i) => {
    const block = dayBlock(v, day, i === 0, offset);
    offset += day.rows.length;
    return block;
  });
}

export function journalTab(v) {
  const { t, tk, st } = v;
  const note = (text) => [v_flex().id("pb-sec-journal").child(sectionNote(text, tk))];
  if (st.jloading) return note(t("settings.secrets.journal.loading"));
  if (st.jerror) return note(t(`settings.secrets.state.${st.jerror}`));
  const lines = st.journal ?? [];
  if (!lines.length) return note(t("settings.secrets.journal.empty"));
  const limit = lines.length >= JOURNAL_LIMIT ? [div().mt(DAY_GAP).text_size(TEXT.mono).text_color(v.c.fg3).child(t("settings.secrets.journal.limit", { n: JOURNAL_LIMIT }))] : [];
  return [v_flex().id("pb-sec-journal").children([...rowsOf(v, lines), ...limit])];
}
