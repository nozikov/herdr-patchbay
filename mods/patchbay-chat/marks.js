import { ownWords } from "./whole-log.js";

const ASK_CHARS = 200, ANSWER_CHARS = 300, MARKS_MIN = 2;

const plain = (text, max) => String(text ?? "").slice(0, max * 2).replace(/```[^\n]*|[`*#>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

const cleaned = new WeakMap();

function plainOf(x, max) {
  if (cleaned.get(x)?.text !== x.text) cleaned.set(x, { text: x.text, words: plain(x.text, max) });
  return cleaned.get(x).words;
}

export function marksOf(said) {
  const out = [];
  let answer = null;
  const close = () => { if (out.length && answer) out[out.length - 1].answer = plainOf(answer, ANSWER_CHARS); };
  for (const x of said) {
    if (!ownWords(x)) { if (x.kind === "agent" && !x.note) answer = x; continue; }
    close();
    answer = null;
    out.push({ id: x.id, n: out.length + 1, ask: plainOf(x, ASK_CHARS), answer: "", at: x.at });
  }
  close();
  return out.length < MARKS_MIN ? [] : out;
}

export function dotWindow(marks, nowId, shift, room) {
  if (marks.length <= room) return { from: 0, marks };
  const now = Math.max(0, marks.findIndex((m) => m.id === nowId));
  const from = Math.max(0, Math.min(marks.length - room, now - Math.floor(room / 2) + shift));
  return { from, marks: marks.slice(from, from + room) };
}

export function markInView(rows, top, ids) {
  let id = null, startSeen = false;
  for (let i = 0; i <= Math.min(top, rows.length - 1); i++) {
    const found = [rows[i].blk, rows[i].id].find((x) => ids.has(x));
    if (found === undefined) continue;
    if (found !== id) startSeen = i === top;
    id = found;
  }
  return { id, startSeen };
}

export function previousMark(marks, view) {
  const at = marks.findIndex((m) => m.id === view.id);
  if (at < 0) return null;
  return view.startSeen ? marks[at - 1] ?? null : marks[at];
}
