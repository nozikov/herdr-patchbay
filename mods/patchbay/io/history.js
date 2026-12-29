import { exec, home } from "herdr";
import { outputLines } from "../lib/history.js";
import { codexIdOf } from "../lib/session-id.js";
import { readText } from "./data.js";
import { readSideRecords } from "./side-records.js";
import { find as codexLogFinder } from "./session-id.js";

export const HEAD_BYTES = 65536;
export const TAIL_BYTES = 262144;
export const SEARCH_TIMEOUT_MS = 15000;

const CODEX_LOOKUP_TIMEOUT_MS = 5000;
const MAX_CODEX_PIDS = 8;
const MAX_ANCESTRY = 64;
const SESSION_FILE = /\/(\d+)\.json$/;
const CODEX_PROGRAM = "codex";
const CLAUDE_PROGRAM = "claude";
const CODEX_APP_SERVER = "app-server";
const PS_LINE = /^\s*(\d+)\s+(\d+)\s?(.*)$/;

const claudeSessionsDir = () => `${home()}/.claude/sessions`;
const codexIndexFile = () => `${home()}/.codex/session_index.jsonl`;

export async function attempt(run, program, args, timeout = SEARCH_TIMEOUT_MS) {
  try { return await run(program, args, { timeout }); } catch { return null; }
}

const completeLines = (text) => text.slice(0, text.lastIndexOf("\n") + 1);
const tailHoldsFileStart = (head, tail) => tail === head || (completeLines(head) !== "" && tail.startsWith(completeLines(head)));
const afterFirstLine = (text) => (text.includes("\n") ? text.slice(text.indexOf("\n") + 1) : "");

export async function readEnds(path, { run = exec } = {}) {
  const [h, t] = await Promise.all([
    attempt(run, "head", ["-c", String(HEAD_BYTES), path]),
    attempt(run, "tail", ["-c", String(TAIL_BYTES), path]),
  ]);
  const head = h?.code === 0 ? h.stdout : "";
  const tail = t?.code === 0 ? t.stdout : "";
  const whole = tailHoldsFileStart(head, tail);
  return { head: outputLines(head), tail: outputLines(whole ? tail : afterFirstLine(tail)), whole };
}

async function readQuietly(read, path) {
  try { return await read(path); } catch { return null; }
}

export async function codexTitles({ read = readText } = {}) {
  const titles = new Map();
  for (const line of outputLines(await readQuietly(read, codexIndexFile()))) {
    let rec;
    try { rec = JSON.parse(line); } catch { continue; }
    if (typeof rec?.id === "string" && typeof rec.thread_name === "string" && rec.thread_name.trim()) titles.set(rec.id, rec.thread_name);
  }
  return titles;
}

export async function sideIds() {
  try {
    return new Set((await readSideRecords()).branches.map((b) => b.conv));
  } catch { return new Set(); }
}

export async function folderExists(path, { run = exec } = {}) {
  if (typeof path !== "string" || !path) return false;
  return (await attempt(run, "test", ["-d", path]))?.code === 0;
}

async function claudeSessionId(pid, read) {
  try {
    const id = JSON.parse((await read(`${claudeSessionsDir()}/${pid}.json`)) ?? "").sessionId;
    return typeof id === "string" && id ? id : null;
  } catch { return null; }
}

const programName = (token) => (token ?? "").split("/").pop();
const runs = (proc, program) => proc.argv.slice(0, 2).some((token) => programName(token) === program);

async function processesOf(run) {
  const procs = new Map();
  for (const line of outputLines((await attempt(run, "ps", ["-axo", "pid=,ppid=,args="]))?.stdout)) {
    const m = PS_LINE.exec(line);
    if (m) procs.set(Number(m[1]), { ppid: Number(m[2]), argv: m[3].trim().split(/\s+/) });
  }
  return procs;
}

function descendsFrom(pid, procs, roots) {
  let p = procs.get(pid)?.ppid;
  for (let hops = 0; p && hops < MAX_ANCESTRY; hops++) {
    if (roots.has(p)) return true;
    p = procs.get(p)?.ppid;
  }
  return false;
}

const ownedBy = (pid, procs, roots) => roots.has(pid) || descendsFrom(pid, procs, roots);

async function claudeOutside(herdr, procs, run, read) {
  const r = await attempt(run, "find", [claudeSessionsDir(), "-maxdepth", "1", "-type", "f", "-name", "*.json"]);
  const pids = outputLines(r?.stdout).map((p) => Number(SESSION_FILE.exec(p)?.[1]))
    .filter((pid) => procs.has(pid) && runs(procs.get(pid), CLAUDE_PROGRAM) && !ownedBy(pid, procs, herdr));
  return (await Promise.all(pids.map((pid) => claudeSessionId(pid, read)))).filter(Boolean);
}

async function codexSessionOf(pid, run) {
  const r = await attempt(run, "sh", ["-c", codexLogFinder, "patchbay", String(pid)], CODEX_LOOKUP_TIMEOUT_MS);
  return r?.code === 0 ? codexIdOf(r.stdout) : null;
}

function codexOutsidePids(herdr, procs) {
  const codex = [...procs].filter(([, proc]) => runs(proc, CODEX_PROGRAM)).map(([pid]) => pid);
  const roots = new Set([...herdr, ...codex]);
  return codex.filter((pid) => !herdr.has(pid) && !procs.get(pid).argv.includes(CODEX_APP_SERVER) && !descendsFrom(pid, procs, roots));
}

async function codexOutside(herdr, procs, run) {
  const pids = codexOutsidePids(herdr, procs).slice(0, MAX_CODEX_PIDS);
  return (await Promise.all(pids.map((pid) => codexSessionOf(pid, run)))).filter(Boolean);
}

export async function outsideSessions(herdrPids, { run = exec, read = readText } = {}) {
  const herdr = new Set([...(herdrPids ?? [])].map(Number));
  const procs = await processesOf(run);
  const [claude, codex] = await Promise.all([claudeOutside(herdr, procs, run, read), codexOutside(herdr, procs, run)]);
  return new Set([...claude, ...codex]);
}
