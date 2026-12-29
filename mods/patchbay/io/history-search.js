import { exec } from "herdr";
import { HISTORY_AGENTS, FILE_AGENTS, LOG_AGENTS, agentOfPath } from "../lib/history-agents.js";
import { PAGE, HITS_PER_FILE, LINE_CAP, filesArgs, linesArgs, countArgs, parseLines, parseCounts, hitOf, conversationOf, metaCandidateIds,
  outputLines, openingArgs } from "../lib/history.js";
import { namedOf } from "../lib/history-antigravity.js";
import { claudeDir, codexDir, piDir, readText } from "./data.js";
import { attempt, readEnds, codexTitles } from "./history.js";
import { antigravityLogs } from "./history-antigravity.js";
import { opencodeCandidates, opencodePage } from "./history-opencode.js";
import { watchedRun } from "./watched-run.js";

const READ_POOL = 8;
const MS_PER_SECOND = 1000;
const HERDR_EXEC_OUTPUT_BYTES = 8 * 1024 * 1024;
const LINE_WITH_PATH_BYTES = 2 * LINE_CAP;
const FILES_PER_LINES_QUERY = Math.floor(HERDR_EXEC_OUTPUT_BYTES / (HITS_PER_FILE * LINE_WITH_PATH_BYTES));
export const FILES_PER_STAT = 400;
const RG_OUTPUT_CODES = new Set([0, 2]);
const RG_ANSWER_CODES = new Set([0, 1, 2]);
const SEARCH_FAILED = "patchbay: history: rg did not run";
const STAT_LINE = /^(\d+) (.+)$/;

const emptyResult = () => ({ convs: [], hits: new Map(), counts: new Map(), inFiles: new Set(), rest: [], failed: false });
const dirsNow = () => ({ claudeDir: claudeDir(), codexDir: codexDir(), piDir: piDir() });

async function rgOut(run, args) {
  const r = await attempt(run, "rg", args);
  return r && RG_OUTPUT_CODES.has(r.code) ? r.stdout : "";
}

function logOf(path, dirs) {
  const agent = agentOfPath(path, dirs);
  const id = agent ? HISTORY_AGENTS[agent].idOf(path) : null;
  return id ? { agent, path, id } : null;
}

const logsOf = (paths, dirs) => paths.map((path) => logOf(path, dirs)).filter(Boolean);

async function eachPooled(items, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(READ_POOL, items.length) }, worker));
  return out;
}

const batchesOf = (items, size) => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

async function timed(logs, run) {
  const answers = await eachPooled(batchesOf(logs, FILES_PER_STAT), (batch) => attempt(run, "stat", ["-f", "%m %N", ...batch.map((l) => l.path)]));
  const mtimes = new Map();
  for (const line of answers.flatMap((r) => outputLines(r?.stdout))) {
    const m = STAT_LINE.exec(line);
    if (m) mtimes.set(m[2], Number(m[1]) * MS_PER_SECOND);
  }
  return logs.filter((l) => mtimes.has(l.path)).map((l) => ({ ...l, mtime: mtimes.get(l.path) }));
}

const newestFirst = (logs) => [...logs].sort((a, b) => b.mtime - a.mtime);

async function matchingLines(words, logs, run) {
  const queries = LOG_AGENTS.flatMap((a) => batchesOf(logs.filter((l) => l.agent === a.key).map((l) => l.path), FILES_PER_LINES_QUERY)
    .map((batch) => linesArgs(words, batch, a.countPattern)));
  const outputs = await eachPooled(queries, (args) => rgOut(run, args));
  return new Map(outputs.flatMap((stdout) => [...parseLines(stdout)]));
}

async function openingLines(log, run) {
  const r = await attempt(run, "rg", openingArgs(HISTORY_AGENTS[log.agent].personPattern, log.path));
  return r?.code === 0 ? outputLines(r.stdout) : [];
}

async function conversationOfLog(log, run) {
  const base = { agent: log.agent, path: log.path, mtime: log.mtime };
  const ends = await readEnds(log.path, { run });
  const conv = conversationOf({ ...base, ...ends });
  if (conv.first) return conv;
  const opening = ends.whole ? ends.tail : await openingLines(log, run);
  return opening.length ? conversationOf({ ...base, ...ends, opening }) : conv;
}

const listedFacts = ({ cwd, title }) => (cwd ? { cwd, title } : {});
const conversationsOf = (logs, run) => eachPooled(logs, async (l) => ({ ...await conversationOfLog(l, run), ...listedFacts(l) }));

async function countsOf(logs, run) {
  const counts = new Map();
  const perAgent = await Promise.all(LOG_AGENTS.map((a) => {
    const paths = logs.filter((l) => l.agent === a.key).map((l) => l.path);
    return paths.length ? rgOut(run, countArgs(a.countPattern, paths)) : "";
  }));
  for (const stdout of perAgent) for (const [path, n] of parseCounts(stdout)) counts.set(path, n);
  return counts;
}

const isCodex = (c) => c.agent === HISTORY_AGENTS.codex.key;
const withTitles = (convs, titles) => convs.map((c) => (isCodex(c) && !c.title && titles.has(c.id) ? { ...c, title: titles.get(c.id) } : c));

async function firstFiles(word, dirs, run) {
  const r = await attempt(run, "rg", filesArgs(word, FILE_AGENTS.flatMap((a) => a.roots(dirs))));
  if (!r || !RG_ANSWER_CODES.has(r.code)) throw new Error(SEARCH_FAILED);
  return RG_OUTPUT_CODES.has(r.code) ? outputLines(r.stdout) : [];
}

async function listedWith(word, listed, run) {
  const found = await eachPooled(batchesOf(listed, FILES_PER_STAT), (batch) => rgOut(run, filesArgs(word, batch.map((l) => l.path))));
  const paths = new Set(found.flatMap(outputLines));
  return listed.filter((l) => paths.has(l.path));
}

async function matchingLogs(words, dirs, listing, run) {
  const [files, held] = await Promise.all([firstFiles(words[0], dirs, run), listing.then((listed) => listedWith(words[0], listed, run))]);
  let logs = [...logsOf(files, dirs), ...held];
  for (const word of words.slice(1)) {
    if (!logs.length) break;
    const found = new Set(outputLines(await rgOut(run, filesArgs(word, logs.map((l) => l.path)))));
    logs = logs.filter((l) => found.has(l.path));
  }
  return logs;
}

async function logPaths(dirs, run) {
  const finds = FILE_AGENTS.flatMap((a) => a.roots(dirs).map((root) => attempt(run, "find", a.findArgs(root))));
  return (await Promise.all(finds)).flatMap((r) => outputLines(r?.stdout));
}

async function namedLogs(ids, inFileLogs, dirs, run) {
  const known = new Set(inFileLogs.map((l) => l.id));
  const wanted = new Set(ids.filter((id) => !known.has(id)));
  if (!wanted.size) return [];
  return logsOf(await logPaths(dirs, run), dirs).filter((l) => wanted.has(l.id));
}

function hitsOf(words, logs, linesByFile) {
  const hits = new Map();
  for (const l of logs) {
    const hit = hitOf(linesByFile.get(l.path) ?? [], words, l.agent);
    if (hit) hits.set(l.path, hit);
  }
  return hits;
}

const uniqueByPath = (logs) => [...new Map(logs.map((l) => [l.path, l])).values()];
const inFile = (log) => LOG_AGENTS.includes(HISTORY_AGENTS[log.agent]);

async function filesPage(logs, words, titles, job, stale) {
  const hits = words.length && logs.length ? hitsOf(words, logs, await matchingLines(words, logs, job)) : new Map();
  const convs = stale() ? [] : withTitles(await conversationsOf(logs, job), titles);
  const counts = stale() ? new Map() : await countsOf(logs, job);
  return { convs, hits, counts };
}

async function nextPage({ logs, inFiles }, words, titles, job, stale) {
  const picked = logs.slice(0, PAGE);
  if (!picked.length || stale()) return emptyResult();
  const files = await filesPage(picked.filter(inFile), words, titles, job, stale);
  const stored = stale() ? emptyResult() : await opencodePage(picked.filter((l) => !inFile(l)), words, job);
  if (stale()) return emptyResult();
  return { convs: [...files.convs, ...stored.convs], hits: new Map([...files.hits, ...stored.hits]),
    counts: new Map([...files.counts, ...stored.counts]), inFiles, rest: logs.slice(PAGE) };
}

async function matching(words, names, titles, dirs, job) {
  const listing = antigravityLogs(job);
  const inFileLogs = await matchingLogs(words, dirs, listing, job);
  const ids = metaCandidateIds(words, names, titles);
  const [named, stored] = await Promise.all([namedLogs(ids, inFileLogs, dirs, job), opencodeCandidates(words, ids, job)]);
  const files = await timed(uniqueByPath([...inFileLogs, ...named, ...namedOf(await listing, words, names)]), job);
  return { logs: newestFirst([...files, ...stored]), inFiles: new Set([...inFileLogs, ...stored.filter((l) => l.inText)].map((l) => l.path)) };
}

const never = () => false;
const NOT_RUN = Object.freeze({ code: 1, stdout: "", stderr: "" });
const untilStale = (run, stale) => (program, args, options) => (stale() ? Promise.resolve(NOT_RUN) : run(program, args, options));

async function answered(run, stale, find) {
  const { job, seen } = watchedRun(untilStale(run, stale));
  const page = await find(job);
  return { ...page, failed: seen.failed };
}

export async function searchLogs(words, { names = new Map(), stale = never, run = exec, read = readText } = {}) {
  if (!Array.isArray(words) || !words.length) return emptyResult();
  const titles = await codexTitles({ read });
  return answered(run, stale, async (job) => nextPage(await matching(words, names, titles, dirsNow(), job), words, titles, job, stale));
}

async function recentPage(job, stale, read) {
  const dirs = dirsNow();
  const found = Promise.all([logPaths(dirs, job), antigravityLogs(job)]);
  const [files, stored] = await Promise.all([found.then(([paths, listed]) => timed([...logsOf(paths, dirs), ...listed], job)), opencodeCandidates([], [], job)]);
  return nextPage({ logs: newestFirst([...files, ...stored]), inFiles: new Set() }, [], await codexTitles({ read }), job, stale);
}

export const recentLogs = ({ stale = never, run = exec, read = readText } = {}) => answered(run, stale, (job) => recentPage(job, stale, read));

export async function moreLogs(held, { stale = never, run = exec, read = readText } = {}) {
  const titles = await codexTitles({ read });
  return answered(run, stale, (job) => nextPage({ logs: held?.rest ?? [], inFiles: held?.inFiles ?? new Set() }, held?.words ?? [], titles, job, stale));
}
