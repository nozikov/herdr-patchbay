import { memoryOffFlags } from "./agent-memory.js";
import { HISTORY_AGENTS, historyAgentOf } from "./history-agents.js";
import { projectForCwd } from "./config.js";
import { taskFromBranch } from "./task.js";
import { agentFlags } from "./models.js";
import { flagsBeyondRun, runWithFlags } from "./launch-flags.js";
import { installedProgram, slug, goodRef, projectFolders } from "./new-session.js";
import { branchFor, lookupKey, LIMITS } from "./tasks-start.js";
import { knownId } from "./session-id.js";
import { markOf } from "./world-mark.js";

export const LINE_CAP = 65536;
export const HITS_PER_FILE = 8;
export const PAGE = 50;
export const SNIPPET = 160;
export const BEFORE_ROOM = 28;

const MAX_WORDS = 8;
const TITLE_CODE_POINTS = 80;
const LOG_SUFFIX = ".jsonl";
const TEMP_FOLDERS = ["/private/tmp", "/tmp", "/var/folders", "/private/var/folders"];
const REGEX_SPECIAL = /[.*+?^${}()|[\]\\]/g;
const RG_REGEX_SPECIAL = /[\\.+*?()|[\]{}^$#&\-~]/g;
const COUNT = /^\d+$/;
const QUIET = "--no-messages";
const ALL_FILES = "--no-ignore";

export const queryWords = (text) => String(text ?? "").toLowerCase().split(/\s+/).filter(Boolean).slice(0, MAX_WORDS);

export const filesArgs = (word, targets) => ["-l", "-i", "-F", QUIET, ALL_FILES, "-g", `*${LOG_SUFFIX}`, "-e", word, "--", ...targets];

const rgLiteral = (word) => word.replace(RG_REGEX_SPECIAL, "\\$&");
const wordAfterMarker = (marker, word) => `(?:${marker}).*(?i:${rgLiteral(word)})`;

export const linesArgs = (words, files, marker) => [QUIET, ALL_FILES, "--with-filename", "--no-line-number",
  "-m", String(HITS_PER_FILE), "--max-columns", String(LINE_CAP), ...words.flatMap((w) => ["-e", wordAfterMarker(marker, w)]), "--", ...files];

export const openingArgs = (pattern, path) => [QUIET, ALL_FILES, "-m", String(HITS_PER_FILE), "--max-columns", String(LINE_CAP),
  "-e", pattern, "--", path];

export const countArgs = (pattern, files) => ["-c", QUIET, ALL_FILES, "--with-filename", "-e", pattern, "--", ...files];

export const outputLines = (stdout) => String(stdout ?? "").split("\n").filter(Boolean);

export function parseLines(stdout) {
  const byFile = new Map();
  for (const line of outputLines(stdout)) {
    const end = line.indexOf(`${LOG_SUFFIX}:`);
    if (end < 0) continue;
    const path = line.slice(0, end + LOG_SUFFIX.length);
    if (!byFile.has(path)) byFile.set(path, []);
    byFile.get(path).push(line.slice(end + LOG_SUFFIX.length + 1));
  }
  return byFile;
}

export function parseCounts(stdout) {
  const counts = new Map();
  for (const line of outputLines(stdout)) {
    const cut = line.lastIndexOf(":");
    const n = line.slice(cut + 1);
    if (cut > 0 && COUNT.test(n)) counts.set(line.slice(0, cut), Number(n));
  }
  return counts;
}

const oneLine = (text) => String(text).replace(/\s+/g, " ").trim();
const wordPattern = (word) => new RegExp(word.replace(REGEX_SPECIAL, "\\$&"), "iu");

function firstMatch(text, words) {
  let best = null;
  for (const word of words) {
    const m = wordPattern(word).exec(text);
    if (m && (!best || m.index < best.index)) best = { index: m.index, length: m[0].length };
  }
  return best;
}

const ELLIPSIS = "…";
const isHighSurrogate = (code) => code >= 0xd800 && code <= 0xdbff;
const isLowSurrogate = (code) => code >= 0xdc00 && code <= 0xdfff;
const wholeEnd = (text, end) => (isHighSurrogate(text.charCodeAt(end - 1)) ? end - 1 : end);

function wordStartFrom(text, cut, index) {
  const from = isLowSurrogate(text.charCodeAt(cut)) ? cut + 1 : cut;
  if (text[from - 1] === " ") return from;
  const space = text.indexOf(" ", from);
  return space >= 0 && space < index ? space + 1 : from;
}

function beforeOf(text, index) {
  if (index <= BEFORE_ROOM) return text.slice(0, index);
  return ELLIPSIS + text.slice(wordStartFrom(text, index - BEFORE_ROOM + ELLIPSIS.length, index), index);
}

function cutAround(text, { index, length }) {
  const end = wholeEnd(text, index + Math.min(length, SNIPPET));
  const before = beforeOf(text, index);
  const room = Math.max(0, SNIPPET - before.length - (end - index));
  return { before, match: text.slice(index, end), after: text.slice(end, wholeEnd(text, Math.min(text.length, end + room))) };
}

export function snippetOf(text, words) {
  const one = oneLine(text ?? "");
  const found = one ? firstMatch(one, words) : null;
  return found ? cutAround(one, found) : null;
}

export function hitOf(lines, words, agent) {
  const turnOf = HISTORY_AGENTS[agent]?.turnOf;
  if (!turnOf || !words.length) return null;
  for (const line of lines) {
    const hit = snippetOf(turnOf(line)?.text, words);
    if (hit) return hit;
  }
  return null;
}

const underFolder = (cwd, root) => cwd === root || cwd.startsWith(`${root}/`);

export function keeps(conv, { sideIds }) {
  if (conv.sidechain || sideIds?.has(conv.id)) return false;
  if (typeof conv.cwd !== "string" || !conv.cwd || TEMP_FOLDERS.some((root) => underFolder(conv.cwd, root))) return false;
  return Boolean(conv.first) || (conv.last ?? []).some((t) => t.who === "you");
}

const firstPersonTurn = (a, lines) => {
  for (const line of lines) {
    const t = a.turnOf(line);
    if (t?.who === "you") return t;
  }
  return null;
};

export function conversationOf({ agent, path, mtime, head, tail, opening = [] }) {
  const a = HISTORY_AGENTS[agent];
  const start = a.headOf(head);
  const end = a.headOf(tail);
  const place = a.placeOf({ start, end, opening: a.headOf(opening) });
  return {
    id: a.idOf(path), agent, path, at: mtime,
    cwd: place.cwd, branch: place.branch, title: end.title ?? start.title, sidechain: start.sidechain,
    first: firstPersonTurn(a, head) ?? firstPersonTurn(a, opening),
    last: tail.map((line) => a.turnOf(line)).filter(Boolean),
  };
}

const firstCodePoints = (text, n) => [...oneLine(text)].slice(0, n).join("");

function placesOf(config) {
  const places = new Map();
  for (const w of config?.worlds ?? []) {
    for (const p of w.projects ?? []) places.set(p.id, { worldId: w.id, projectId: p.id, ...markOf(w), projectName: p.name || p.id });
  }
  return places;
}

const NOWHERE = Object.freeze({ worldId: null, projectId: null, hue: null, projectName: null });

function placeOf(config, cwd, places) {
  const found = projectForCwd(config, cwd);
  return (found && places.get(found.projectId)) ?? NOWHERE;
}

function lastWordsOf(conv) {
  const reply = conv.last.findLast((t) => t.who === "agent");
  return reply ? firstCodePoints(reply.text, SNIPPET) : null;
}

function nameOf(conv, stored) {
  const opening = conv.first ?? conv.last.find((t) => t.who === "you");
  const title = stored?.name || conv.title || firstCodePoints(opening?.text ?? "", TITLE_CODE_POINTS);
  return { title, task: stored?.task || taskFromBranch(conv.branch, conv.cwd) || taskFromBranch(title, null) };
}

function rowOf(conv, ctx, places) {
  const { title, task } = nameOf(conv, ctx.names?.get(conv.id));
  return {
    id: conv.id, agent: conv.agent, path: conv.path, title, at: conv.at, cwd: conv.cwd,
    ...placeOf(ctx.config, conv.cwd, places), task,
    count: ctx.counts?.get(conv.path) ?? null, hit: ctx.hits?.get(conv.path) ?? null, lastWords: lastWordsOf(conv),
    live: ctx.live?.get(conv.id) ?? null, outside: Boolean(ctx.outside?.has(conv.id)),
  };
}

export const lastSegment = (cwd) => (typeof cwd === "string" ? cwd.replace(/\/+$/, "").split("/").pop() : null);

export const META_LOOKUPS = 20;

const fieldsText = (fields) => fields.filter((f) => typeof f === "string" && f).join("\n").toLowerCase();
const holdsAll = (text, words) => words.length > 0 && words.every((w) => text.includes(w.toLowerCase()));

function metaText(conv, names) {
  const stored = names?.get(conv.id);
  const task = stored?.task || taskFromBranch(conv.branch, conv.cwd) || taskFromBranch(conv.title, null);
  return fieldsText([conv.title, stored?.name, task, conv.branch, lastSegment(conv.cwd)]);
}

export function metaMatches(conv, names, words) {
  const text = metaText(conv, names);
  return words.some((w) => text.includes(w.toLowerCase()));
}

export function metaCandidateIds(words, names, titles) {
  const ids = new Set();
  for (const [id, stored] of names ?? []) if (holdsAll(fieldsText([stored?.name, stored?.task]), words)) ids.add(id);
  for (const [id, title] of titles ?? []) if (holdsAll(fieldsText([title]), words)) ids.add(id);
  return [...ids].slice(0, META_LOOKUPS);
}

function answersQuery(conv, ctx) {
  const words = ctx.words ?? [];
  if (!words.length) return true;
  const fromFiles = Boolean(ctx.inFiles?.has(conv.path));
  if (fromFiles && (ctx.hits?.has(conv.path) || metaMatches(conv, ctx.names, words))) return true;
  return holdsAll(metaText(conv, ctx.names), words);
}

function newestPerId(convs) {
  const byId = new Map();
  for (const conv of convs) if (!byId.has(conv.id) || byId.get(conv.id).at < conv.at) byId.set(conv.id, conv);
  return [...byId.values()];
}

export function rowsOf(convs, ctx) {
  const places = placesOf(ctx.config);
  const rows = newestPerId(convs.filter((conv) => keeps(conv, ctx) && answersQuery(conv, ctx))).map((conv) => rowOf(conv, ctx, places));
  const inScope = ctx.scope === "one" ? rows.filter((r) => r.projectId === ctx.projectId) : rows;
  return inScope.sort((a, b) => b.at - a.at);
}

export function previewOf(row, conv, { folderExists }) {
  return {
    branch: conv.branch, folder: conv.cwd, day: conv.at, first: conv.first, last: conv.last,
    canResume: Boolean(folderExists) && !row.live, live: row.live, outside: row.outside,
  };
}

const parkedFromOf = (req) => (typeof req.parkedFrom === "string" && req.parkedFrom ? { parkedFrom: req.parkedFrom } : {});

export function resumePlan(req, config, programs) {
  const agent = historyAgentOf(req.agent);
  const program = agent ? installedProgram(programs, agent.key) : null;
  if (!program) return { error: "no-agent" };
  if (!knownId(req.id)) return { error: "no-id" };
  const run = req.flags ? runWithFlags(agent.key, program.run, req.flags) : program.run;
  const kept = req.flags ? flagsBeyondRun(agent.key, req.flags, run) : agentFlags(agent.key, config?.chat);
  const flags = req.memoryOff ? [...kept, ...memoryOffFlags(agent.key, [...run, ...kept])] : kept;
  return {
    cwd: req.cwd, createWorktree: null, agent: agent.key,
    agentArgv: agent.resumeArgv(run, flags, req.id),
    firstMessage: null, record: { name: req.name ?? null, task: req.task ?? null, projectId: req.projectId ?? null, ...parkedFromOf(req), ...(req.view ? { view: req.view } : {}) },
  };
}

export function resumeRepo(config, projectId, cwd) {
  if (typeof cwd !== "string" || !cwd) return null;
  const holding = projectFolders(config, projectId).filter((f) => underFolder(cwd, f.replace(/\/+$/, "")));
  return holding.sort((a, b) => b.length - a.length)[0] ?? null;
}

const RESUME_BRANCH_ID = 8;

function taskBranch(task, name) {
  if (typeof task !== "string" || task.length > LIMITS.task || !lookupKey(task)) return null;
  const branch = branchFor(task, name);
  return goodRef(branch) ? branch : null;
}

export function resumeBranch({ task, name, id }) {
  const fromTask = taskBranch(task, name);
  if (fromTask) return fromTask;
  if (slug(name ?? "")) return null;
  return `history-${String(id).slice(0, RESUME_BRANCH_ID)}`;
}
