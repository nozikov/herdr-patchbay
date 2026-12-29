import { RULE, BOXED, PREVIEW_DIALOG_FOOTER, screenLines, questionText } from "./question-rows.js";
import { readPanel } from "./question-panel.js";

const TABS = /^\s*(?:←\s+)?((?:[☐☒]\s+\S.*?)(?:\s{2}[☐☒]\s+\S.*?)*)(?:\s{2}✔ Submit)?(?:\s{2}→)?\s*$/;
const OPTION = /^(❯| ) (\d+)\. (.*)$/;
const ABOUT = /^ {5,}\S/;
const SUBMIT_ROW = /^(❯| ) {4}Submit$/;
const FOOTER = /^Enter to select · .*to navigate · .*Esc to cancel$/;
const EMPTY_TEXT = /^Type something\.?$/;
const REVIEW_TITLE = /^Review your answers$/;
const READY = /^Ready to submit your answers\?$/;
const ASKED = /^ ● (.+)$/;
const REVIEW_TEXT = /^ {3,}\S/;
const ANSWER = /^ {3}→ (.*)$/;

function answersOf(lines) {
  const groups = [];
  for (const l of lines) if (ASKED.test(l)) groups.push([]); else groups.at(-1)?.push(l);
  return groups.map((g) => (g.length === 1 && ANSWER.test(g[0]) ? ANSWER.exec(g[0])[1] : null));
}

function frameStart(ls) {
  for (let i = ls.length - 2; i >= 0; i--) if (RULE.test(ls[i]) && TABS.test(ls[i + 1])) return i;
  return -1;
}

function tabsOf(line) {
  const parts = TABS.exec(line)[1].split(/\s{2,}(?=[☐☒✔])/).filter((p) => !p.startsWith("✔"));
  return { steps: parts.length, step: parts.findIndex((p) => p.startsWith("☐")), submits: /\s{2}✔ Submit(?:\s|$)/.test(line) };
}

function rowsOf(lines) {
  const rows = [];
  let submit = null;
  for (const line of lines) {
    const m = OPTION.exec(line);
    if (m) rows.push({ n: Number(m[2]), label: m[3], cursor: m[1] === "❯" });
    else if (SUBMIT_ROW.test(line) && submit === null) submit = line.startsWith("❯");
    else if (line && !(ABOUT.test(line) && rows.length && submit === null)) return null;
  }
  return rows.every((r, i) => r.n === i + 1) && rows.length ? { rows, submit } : null;
}

function cursorOf(rows, submit) {
  const marked = rows.flatMap((r, i) => (r.cursor ? [i] : []));
  if (submit) marked.push(rows.length);
  return marked.length === 1 ? marked[0] : -1;
}

function boxesOf(rows) {
  const boxed = rows.map((r) => BOXED.exec(r.label));
  if (boxed.every(Boolean)) return { multi: true, labels: boxed.map((b) => b[2]), ticked: boxed.map((b) => b[1] === "✔") };
  if (boxed.some(Boolean)) return null;
  return { multi: false, labels: rows.map((r) => r.label), ticked: rows.map(() => false) };
}

function chatRowFits(lines, rows) {
  const left = lines.filter(Boolean);
  return left.length === 1 && new RegExp(`^(❯| ) ${rows + 1}\\. Chat about this$`).test(left[0]);
}

function questionDialog(body, tabs) {
  const footer = body[body.length - 1];
  const rule = body.findIndex((l) => RULE.test(l));
  if (!FOOTER.test(footer ?? "") || PREVIEW_DIALOG_FOOTER.test(footer) || rule < 0) return null;
  const above = body.slice(0, rule);
  const first = above.findIndex((l) => OPTION.test(l));
  const question = questionText(above.slice(0, Math.max(first, 0)));
  const found = first < 0 ? null : rowsOf(above.slice(first));
  if (!question || !found || !chatRowFits(body.slice(rule + 1, -1), found.rows.length)) return null;
  const boxes = boxesOf(found.rows);
  if (!boxes || boxes.multi !== (found.submit !== null)) return null;
  const textRow = found.rows.length - 1;
  if (textRow < 1) return null;
  return {
    question, options: boxes.labels.slice(0, textRow), cursor: cursorOf(found.rows, found.submit), step: tabs.step,
    steps: tabs.steps, multi: boxes.multi, ticked: boxes.ticked.slice(0, textRow), review: false,
    submits: tabs.submits, typed: EMPTY_TEXT.test(boxes.labels[textRow]) ? "" : boxes.labels[textRow],
    ownTicked: boxes.ticked[textRow], asked: [], answers: [],
  };
}

function reviewDialog(body, tabs) {
  const ready = body.findIndex((l) => READY.test(l));
  const rows = body.slice(ready + 1).filter(Boolean).map((l) => OPTION.exec(l));
  if (ready < 0 || rows.length !== 2 || !rows.every(Boolean)) return null;
  if (rows[0][3] !== "Submit answers" || rows[1][3] !== "Cancel" || rows[0][2] !== "1" || rows[1][2] !== "2") return null;
  const lines = body.slice(body.findIndex((l) => REVIEW_TITLE.test(l)) + 1, ready).filter(Boolean);
  if (!lines.every((l) => ASKED.test(l) || REVIEW_TEXT.test(l))) return null;
  return {
    question: body[ready], options: ["Submit answers", "Cancel"], cursor: cursorOf(rows.map((r) => ({ cursor: r[1] === "❯" })), null),
    step: tabs.steps, steps: tabs.steps, multi: false, ticked: [false, false], review: true,
    submits: tabs.submits, typed: "", ownTicked: false, asked: lines.flatMap((l) => ASKED.exec(l)?.slice(1, 2) ?? []),
    answers: ASKED.test(lines[0] ?? "") ? answersOf(lines) : [],
  };
}

export function read(text) {
  if (typeof text !== "string") return null;
  const ls = screenLines(text);
  const o = frameStart(ls);
  if (o < 0) return readPanel(ls);
  const tabs = tabsOf(ls[o + 1]);
  const body = ls.slice(o + 2);
  return REVIEW_TITLE.test(body.find(Boolean) ?? "") ? reviewDialog(body, tabs) : questionDialog(body, tabs);
}

const DIGIT_KEYS = 9;
const digit = (i) => (i < DIGIT_KEYS ? [String(i + 1)] : null);
const digitIsSafe = (d) => d.cursor >= 0 && d.cursor !== d.options.length;
const moves = (from, to) => (from < 0 ? null : Array(Math.abs(to - from)).fill(to > from ? "down" : "up"));
const pickOne = (i, d) => (digitIsSafe(d) ? digit(i) : null);
const toggle = (i, d) => (d.multi && digitIsSafe(d) ? digit(i) : null);

function other(d) {
  const to = d.review ? null : moves(d.cursor, d.options.length);
  return to && d.typed ? [...to, "ctrl+u"] : to;
}

export const keys = Object.freeze({
  pick: (i, d) => (d.multi ? toggle(i, d) : pickOne(i, d)),
  toggle,
  other,
  next: Object.freeze(["tab"]),
  back: Object.freeze(["left"]),
  submit: Object.freeze(["enter"]),
  confirmRow(d) {
    const row = d.options.length + 1;
    return d.cursor === row ? ["enter"] : moves(d.cursor, row);
  },
});

export const flow = Object.freeze({
  advances: (q) => !q.multi,
  reviews: (list) => list.length > 1 || Boolean(list[0]?.multi),
  join: (labels) => labels.join(", "),
});
