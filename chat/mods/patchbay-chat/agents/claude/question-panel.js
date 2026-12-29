import { RULE, BOXED, PREVIEW_DIALOG_FOOTER, questionText } from "./question-rows.js";

const HEAD = /^ {2}Ask(?: · \S.*| {2,}\S.*)$/;
const TITLE = /^ {2}Ask(?: · | {2,})/;
const ANSWERED_TAB = /\s✔$/;
const SUBMIT_TAB = "Submit";
const OPTION = /^ {2}(❯|↑|↓| ) (\d+)\. (.*)$/;
const ABOUT = /^ {5,}\S/;
const SUBMIT_ROW = /^ {2}(❯| ) {4}(?:Submit|Next)$/;
const MORE = /^\s*(?:↑ \d+ more lines? · )?\+(\d+) more options?$/;
const FOOTER = /^(?:↑\/↓ to navigate|←\/→ to switch|enter to \w+|space to toggle)(?: · .+)? · esc to cancel$/;
const REVIEW_ROW = /^ {2}(❯| ) ([12])\. (Submit answers|Cancel)$/;
const ANSWERED = /^ {2}(\S.*?):\s{2,}(\S.*)$/;
const CONTINUED = /^ {4,}(\S.*)$/;
const EMPTY_TEXT = /^Type something(?: else)?\.?$/;

function headAt(ls) {
  for (let i = ls.length - 2; i >= 0; i--) if (RULE.test(ls[i]) && HEAD.test(ls[i + 1])) return i + 1;
  return -1;
}

function tabsOf(lines) {
  const [first, ...more] = lines;
  const alone = first.startsWith("  Ask · ");
  const names = [first.replace(TITLE, ""), ...more].join("   ").split(/\s{2,}/).map((s) => s.trim()).filter(Boolean);
  const merged = names.reduce((all, s) => (s === "✔" && all.length ? [...all.slice(0, -1), `${all.at(-1)} ✔`] : [...all, s]), []);
  if (alone) return { steps: 1, submits: false, answered: false };
  if (merged.at(-1) !== SUBMIT_TAB) return null;
  const asked = merged.slice(0, -1);
  return { steps: asked.length, submits: true, answered: asked.some((s) => ANSWERED_TAB.test(s)) };
}

function rowsOf(lines) {
  const rows = [];
  let submit = null, more = 0;
  for (const line of lines) {
    const option = OPTION.exec(line);
    if (option) rows.push({ n: Number(option[2]), label: option[3], cursor: option[1] === "❯" });
    else if (SUBMIT_ROW.test(line)) submit = line.trimStart().startsWith("❯");
    else if (MORE.test(line)) more = Number(MORE.exec(line)[1]);
    else if (line && !(ABOUT.test(line) && rows.length && submit === null)) return null;
  }
  const inOrder = rows.length && rows.every((r, i) => r.n === rows[0].n + i);
  const total = rows.length + more;
  return inOrder && rows[0].n >= 1 && rows.at(-1).n <= total ? { rows, submit, total } : null;
}

function labelsOf(found) {
  const boxed = found.rows.map((r) => BOXED.exec(r.label));
  const multi = boxed.every(Boolean);
  if ((!multi && boxed.some(Boolean)) || multi !== (found.submit !== null)) return null;
  const labels = Array(found.total).fill(null), ticked = Array(found.total).fill(null);
  found.rows.forEach((r, i) => {
    labels[r.n - 1] = (multi ? boxed[i][2] : r.label).replace(ANSWERED_TAB, "").trim();
    ticked[r.n - 1] = multi ? boxed[i][1] === "✔" : false;
  });
  return { multi, labels, ticked };
}

function cursorOf(found) {
  const marked = found.rows.flatMap((r) => (r.cursor ? [r.n - 1] : []));
  if (found.submit) marked.push(found.total);
  return marked.length === 1 ? marked[0] : -1;
}

function dialogOf(found, boxes, question, tabs) {
  const textRow = found.total - 1, label = boxes.labels[textRow];
  return {
    question, options: boxes.labels.slice(0, textRow), cursor: cursorOf(found), step: null, untouched: !tabs.answered,
    steps: tabs.steps, multi: boxes.multi, ticked: boxes.multi ? boxes.ticked.slice(0, textRow) : Array(textRow).fill(false),
    review: false, submits: tabs.submits, typed: label === null || EMPTY_TEXT.test(label) ? "" : label,
    ownTicked: boxes.ticked[textRow] === true, asked: [], answers: [], direct: boxes.multi && tabs.steps === 1,
  };
}

function questionDialog(body, tabs) {
  const first = body.findIndex((l) => OPTION.test(l));
  if (first < 0) return null;
  const question = questionText(body.slice(0, first));
  const found = rowsOf(body.slice(first));
  if (!question || !found || found.total < 2) return null;
  const boxes = labelsOf(found);
  return boxes ? dialogOf(found, boxes, question, tabs) : null;
}

function answeredOf(lines) {
  const entries = [];
  for (const line of lines) {
    const head = ANSWERED.exec(line), tail = head ? null : CONTINUED.exec(line);
    if (head) entries.push({ header: head[1], answer: head[2] });
    else if (tail && entries.length) entries.at(-1).answer += ` ${tail[1]}`;
    else return null;
  }
  return entries;
}

function reviewDialog(body, tabs, first) {
  const rows = body.slice(first).filter(Boolean).map((l) => REVIEW_ROW.exec(l));
  if (rows.length !== 2 || !rows.every(Boolean) || rows[0][2] !== "1" || rows[1][2] !== "2" || rows[0][3] !== "Submit answers") return null;
  const entries = answeredOf(body.slice(0, first).filter(Boolean));
  if (!entries?.length) return null;
  const marked = rows.flatMap((r, i) => (r[1] === "❯" ? [i] : []));
  return {
    question: "", options: ["Submit answers", "Cancel"], cursor: marked.length === 1 ? marked[0] : -1,
    step: null, untouched: false, steps: tabs.steps, multi: false, ticked: [false, false], review: true, submits: tabs.submits,
    typed: "", ownTicked: false, asked: entries.map((e) => e.header), answers: entries.map((e) => e.answer), byHeader: true, direct: false,
  };
}

export function readPanel(ls) {
  const head = headAt(ls), footer = (ls.at(-1) ?? "").trim();
  if (head < 0 || !FOOTER.test(footer) || PREVIEW_DIALOG_FOOTER.test(footer)) return null;
  const gap = ls.indexOf("", head);
  const tabs = gap < 0 ? null : tabsOf(ls.slice(head, gap));
  if (!tabs) return null;
  const body = ls.slice(gap + 1, -1);
  const review = body.findIndex((l) => REVIEW_ROW.test(l));
  return review < 0 ? questionDialog(body, tabs) : reviewDialog(body, tabs, review);
}
