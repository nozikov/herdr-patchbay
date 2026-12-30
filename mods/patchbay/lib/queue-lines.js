import { ageWords, oneLine } from "./state-lines.js";

const NAME_MAX = 60;
const REASON_MAX = 300;
const HEAD = "In the queue for a free place";
const HINT = "Patchbay starts them by itself in this order and tells the one who asked: never start them again";
export const QUEUE_UNREAD = "The queue of starts is not read yet; ask again in a few seconds.";

const nameOf = (row) => `"${oneLine(row.name, NAME_MAX) ?? ""}"`;
const levelWords = (row) => `importance ${row.priority}${row.raised ? ` (raised to ${row.raised} by waiting)` : ""}`;

function factsOf(row, now) {
  const what = row.kind === "wake" ? "to be woken" : null;
  return [what, row.projectId && `project ${row.projectId}`, row.task && `task ${row.task}`, levelWords(row), `waiting ${ageWords(row.at, now)}`, row.from && `asked for by "${oneLine(row.from, NAME_MAX)}"`]
    .filter(Boolean).join(", ");
}

const waitingLine = (row, place, now) => (row.kind === "answer"
  ? `  ${place}. the owner's answer for ${nameOf(row)}, waiting ${ageWords(row.at, now)}: it is woken before anything else`
  : `  ${place}. ${nameOf(row)}, ${factsOf(row, now)}`);
const failedLine = (row) => `  ${nameOf(row)} could not be ${row.kind === "wake" ? "woken" : "started"}: ${oneLine(row.failed.text, REASON_MAX) ?? ""} It does not start by itself.`;

export function queueLines(queue, { projectId = null, now }) {
  if (queue === undefined) return [QUEUE_UNREAD];
  const rows = queue?.rows ?? [], waiting = rows.filter((row) => !row.failed);
  const isAsked = (row) => projectId === null || row.projectId === projectId;
  const lines = waiting.map((row, i) => (isAsked(row) ? waitingLine(row, i + 1, now) : null)).filter(Boolean);
  const failed = rows.filter((row) => row.failed && isAsked(row)).map(failedLine);
  return lines.length || failed.length ? [`${HEAD} ${waiting.length} (${HINT})`, ...lines, ...failed] : null;
}
