import { finishedUnread } from "./unread.js";
import { sessionWorktree } from "./jump.js";
import { USUAL } from "./priority.js";

const MIN = 60000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

export function ageWords(since, now) {
  if (!since) return "";
  const ms = now - since;
  if (ms < MIN) return "now";
  if (ms < HOUR) return `${Math.floor(ms / MIN)} min`;
  if (ms < 48 * HOUR) return `${Math.floor(ms / HOUR)} h`;
  return `${Math.floor(ms / DAY)} d`;
}

export function oneLine(text, max = Infinity) {
  if (typeof text !== "string") return null;
  const line = text.replace(/\s+/g, " ").trim();
  if (!line) return null;
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

export function stateWords(card) {
  if (card?.state === "waiting") {
    if (card.waitingFor === "ask") return "asks you";
    if (card.waitingFor === "permission") return "waits for your permission";
    if (card.waitingFor === "subagent") return "a helper waits for your permission";
    return "waits for your reply";
  }
  if (card?.parked) return "blocked by the owner";
  if (card?.state === "working") return "working";
  if (finishedUnread(card)) return "finished, not read yet";
  if (card?.state === "seen" || card?.state === "idle") return "free";
  return "no status yet";
}

function sessionRest(card) {
  if (card.parked && card.state !== "waiting") return oneLine(card.parked?.reason, 160);
  if (card.state === "waiting" && card.waitingFor === "permission") return oneLine(card.command, 160);
  if (card.state === "waiting" && card.waitingFor === "subagent") return null;
  return oneLine(card.words, 160);
}

function starterWords(card, cards) {
  if (!card.startedFrom) return "started by the coordinator";
  const parent = (cards ?? []).find((other) => other.id === card.startedFrom);
  if (!parent) return "started by a session that is gone";
  if (parent.coordinates != null || parent.program?.coordinator === true) return "started by the coordinator";
  return `started by "${oneLine(parent.name, 80) ?? ""}"${parent.address ? ` (${parent.address})` : ""}`;
}

const TALK_WORDS = "a topic: it talks a matter over with the owner, asks through the owner's list and gets the answers itself";
const LED_BY_OWNER = "the owner leads this session: no report will come from it; do not type into it, close it or continue its work unless the owner asks";

function taskLine(card, project, cards) {
  const parts = [];
  if (card.task) parts.push(`task ${card.task}`);
  if (card.priority && card.priority !== USUAL) parts.push(`importance ${card.priority}`);
  if (card.branch) parts.push(`branch ${card.branch}`);
  const worktree = sessionWorktree(project, card);
  if (worktree) parts.push(`worktree ${worktree}`);
  const rest = parts.length ? parts.join(", ") : null;
  if (!card.startedBy) return rest;
  const starter = starterWords(card, cards);
  return rest ? `${starter}, ${rest}` : starter;
}

function saidLine(card) {
  const said = oneLine(card.said, 200);
  if (!said) return null;
  const words = oneLine(card.words, 200);
  return said === words ? null : said;
}

export function sessionLines(card, { project, now, you, cards = [] }) {
  const name = oneLine(card.name, 80) ?? "";
  const address = card.address ?? "no address";
  const rest = sessionRest(card);
  const age = ageWords(card.since, now);
  let head = `- ${address} "${name}"${you ? " (you)" : ""}: ${stateWords(card)}`;
  if (age) head += `, ${age}`;
  if (rest) head += `: ${rest}`;
  const lines = [head];
  if (card.star) lines.push(`  ${LED_BY_OWNER}`);
  if (card.talk) lines.push(`  ${TALK_WORDS}`);
  const task = taskLine(card, project, cards);
  if (task) lines.push(`  ${task}`);
  const said = saidLine(card);
  if (said) lines.push(`  said: ${said}`);
  return lines;
}
