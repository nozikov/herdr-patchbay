const QUESTION_CHARS_COMPARED = 40;
const OPTION_CHARS_COMPARED = 24;

export const norm = (s) => String(s ?? "").toLowerCase().replace(/\s+/g, " ").trim().replace(/\s*\(recommended\)$/, "");
const head = (s, n) => norm(s).slice(0, n);
const same = (a, b, n) => head(a, n) === head(b, n);
const squashed = (s) => String(s ?? "").replace(/\s+/g, "");
function apartWhenClipped(labels) {
  const shown = labels.filter((l) => l !== null);
  return new Set(shown.map((l) => head(l, OPTION_CHARS_COMPARED))).size === shown.length;
}
const onConfirmRow = (d) => d.direct === true && d.cursor === d.options.length + 1;
const hiddenTicks = (d) => d.multi && d.options.includes(null);
const shownFits = (dialog, labels) => dialog.options.some((o) => o !== null) && (!hiddenTicks(dialog) || onConfirmRow(dialog))
  && labels.every((l, i) => dialog.options[i] === null || same(l, dialog.options[i], OPTION_CHARS_COMPARED));

export function matches(dialog, question) {
  if (!dialog || dialog.review || !question || !Array.isArray(dialog.options) || !Array.isArray(question.options)) return false;
  const labels = question.options.map((o) => o?.label ?? "");
  if (!labels.length || !norm(question.text) || dialog.multi !== Boolean(question.multi)) return false;
  if (!same(dialog.question, question.text, QUESTION_CHARS_COMPARED) || labels.length !== dialog.options.length) return false;
  if (!apartWhenClipped(labels) || !apartWhenClipped(dialog.options)) return false;
  return shownFits(dialog, labels);
}

const onlyMatch = (d, list, step) => matches(d, list[step]) && list.every((q, j) => j === step || !matches(d, q));
const askedAs = (d, q, shown) => (d.byHeader ? norm(q.header) !== "" && norm(q.header) === norm(shown) : same(q.text, shown, QUESTION_CHARS_COMPARED));
const reviewFits = (d, list) => d.asked.length === list.length && list.every((q, i) => askedAs(d, q, d.asked[i]));
const answerAs = (d, shown, want) => typeof shown === "string" && (d.byHeader ? squashed(shown) === squashed(want) : shown === want);
const inRange = (d, i) => Number.isInteger(i) && i >= 0 && i < d.options.length;
const answersFit = (d, want) => Array.isArray(want) && want.length === d.asked.length
  && d.answers.length === want.length && want.every((a, i) => answerAs(d, d.answers[i], a));
const tickFits = (d, t, wanted) => (t === null ? onConfirmRow(d) : t === wanted);
const ticksFit = (d, want) => !d.multi || (Array.isArray(want) && d.ticked.every((t, i) => tickFits(d, t, want.includes(i))));
const ownOnScreen = (d) => d.multi && (Boolean(d.typed) || Boolean(d.ownTicked));
const dialogShown = (qs, screen) => { const d = qs.read(screen); return d && !ownOnScreen(d) ? d : null; };

const ACTS = Object.freeze({
  pick: (k, d, act) => (inRange(d, act.index) ? k.pick(act.index, d) : null),
  toggle: (k, d, act) => (inRange(d, act.index) ? k.toggle(act.index, d) : null),
  tick: (k, d, act) => {
    if (!d.multi || !inRange(d, act.index) || d.ticked[act.index] === null) return null;
    return d.ticked[act.index] === Boolean(act.on) ? [] : k.toggle(act.index, d);
  },
  other: (k, d) => k.other(d),
  next: (k, d, act) => (d.submits && ticksFit(d, act.want) ? k.next : null),
  back: (k, d) => (d.step > 0 ? k.back : null),
});

const onStep = (d, step) => d.step === null || d.step === step;

function submitKeys(keys, d, list, step, act) {
  if (step !== list.length - 1) return null;
  if (d.review) return reviewFits(d, list) && answersFit(d, act.answers) && d.cursor === 0 ? keys.submit : null;
  if (d.direct) return onlyMatch(d, list, step) && ticksFit(d, act.want) ? keys.confirmRow(d) : null;
  return d.submits && onStep(d, step) && onlyMatch(d, list, step) && ticksFit(d, act.want) ? keys.next : null;
}

export function plan(ad, screen, ask, step, act) {
  const qs = ad?.questions;
  const list = ask?.questions;
  if (!qs || typeof screen !== "string" || !act || !Array.isArray(list) || !list[step]) return null;
  const d = dialogShown(qs, screen);
  if (!d) return null;
  let out;
  if (act.type === "submit") out = submitKeys(qs.keys, d, list, step, act);
  else if (d.review || !onStep(d, step) || !onlyMatch(d, list, step) || !Object.hasOwn(ACTS, act.type)) out = null;
  else out = ACTS[act.type](qs.keys, d, act);
  return out ? [...out] : null;
}

const put = (list, i, value) => list.map((x, j) => (j === i ? value : x));

export function newAnswer(ask) {
  const list = Array.isArray(ask?.questions) ? ask.questions : [];
  return { id: ask?.id ?? null, step: 0, picks: list.map(() => []), other: list.map(() => ""), own: list.map(() => false), folded: false, multi: list.map((q) => Boolean(q?.multi)) };
}

export const ownOf = (state) => state.own ?? state.picks.map(() => false);

export function withPick(state, step, i) {
  const now = state.picks[step] ?? [];
  if (!state.multi?.[step]) return { ...state, picks: put(state.picks, step, [i]), other: put(state.other, step, ""), own: put(ownOf(state), step, false) };
  const picks = now.includes(i) ? now.filter((x) => x !== i) : [...now, i].sort((a, b) => a - b);
  return { ...state, picks: put(state.picks, step, picks) };
}

export function withOther(state, step, text) {
  const words = String(text ?? "");
  const picks = state.multi?.[step] || !words.trim() ? state.picks : put(state.picks, step, []);
  const own = words.trim() ? put(ownOf(state), step, true) : ownOf(state);
  return { ...state, picks, other: put(state.other, step, words), own };
}

export const answered = (state, step) => (state.picks[step]?.length ?? 0) > 0 || Boolean(ownOf(state)[step] && state.other[step]?.trim());

export function ready(state, ask) {
  const n = Array.isArray(ask?.questions) ? ask.questions.length : 0;
  return n > 0 && Array.from({ length: n }, (_, i) => answered(state, i)).every(Boolean);
}
