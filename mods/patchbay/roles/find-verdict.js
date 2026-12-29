import { foundFor } from "../lib/find.js";

const SEARCHED = ["files", "history", "tasks", "ideas"];
const READS = {
  files: (fd) => Boolean(fd.scope) && !fd.filled.files,
  history: (fd, found) => fd.histFailed !== found && (fd.histShown !== found || historyUnread(fd)),
  tasks: (fd) => !fd.filled.tasks,
  ideas: (fd) => !fd.filled.ideas,
};
const BROKE = {
  files: (fd) => fd.filesFailed,
  history: (fd, found) => fd.histFailed === found,
};

const historyUnread = (fd) => !fd.byKind.history.length && Boolean(fd.histHeld?.rest?.length);

function kindsOf(fd, found) {
  if (fd.tab !== "all") return SEARCHED.filter((kind) => kind === fd.tab);
  return found ? SEARCHED : ["history"];
}

export function emptyKey(fd) {
  const found = foundFor(fd.input.value()), kinds = kindsOf(fd, found);
  if (fd.tab === "files" && !fd.scope) return "find.noProject";
  if (kinds.some((kind) => READS[kind](fd, found))) return "find.searching";
  return kinds.some((kind) => BROKE[kind]?.(fd, found)) ? "find.failed" : "find.empty";
}

export const wantsMoreHistory = (fd) => fd.histShown === foundFor(fd.input.value()) && historyUnread(fd);

const narrowsOrWidens = (a, b) => a !== b && (a.startsWith(b) || b.startsWith(a));

export function keptHistory(fd, found) {
  const shown = fd.histShown, kept = Boolean(shown && found) && fd.histFailed !== found && narrowsOrWidens(shown, found);
  return kept ? { ...fd.byKind, history: fd.byKind.history.map((r) => ({ ...r, found })) } : fd.byKind;
}
