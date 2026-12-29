import { exec, home, terminals, shared } from "herdr";
import { BINDINGS, restoreBinding, processStartMs, PROCESS_START_ARGS } from "../lib/binding.js";
import { logAgentOf, isSessionId, isLogOf, largestFile } from "../lib/live.js";
import { claudeDir, codexDir, piDir, opencodeLogDir, readText } from "./data.js";
import { SYNC } from "./opencode-sync.js";
import { sessionIdLookup } from "./session-id.js";
import { antigravityLog, antigravitySession } from "./antigravity-id.js";

const LOOK_WAIT = { timeout: 10000 };

export async function herdrPs() {
  const r = await exec("/bin/sh", ["-c", "ps -o etime=,comm= -p $PPID; echo ---; ps -axo etime=,comm="], { timeout: 5000 });
  return r.code === 0 ? r.stdout : null;
}

function logPattern(agent, id) {
  if (agent === "codex") return { dir: codexDir(), extra: ["-type", "f"], name: `rollout-*${id}.jsonl` };
  if (agent === "pi") return { dir: piDir(), extra: ["-type", "f"], name: `*_${id}.jsonl` };
  if (agent === "opencode") return { dir: opencodeLogDir(), extra: ["-type", "f"], name: `${id}.jsonl` };
  return { dir: claudeDir(), extra: ["-maxdepth", "2", "-type", "f"], name: `${id}.jsonl` };
}

async function opencodeLog(id) {
  try {
    const r = await exec("python3", ["-I", "-c", SYNC, id]);
    const path = r.stdout.trim();
    return r.code === 0 && path.startsWith("/") && path.endsWith(`${id}.jsonl`) && !path.includes("\n") ? path : null;
  } catch { return null; }
}

export async function findLog(agent, id) {
  if (!isSessionId(id)) return null;
  if (agent === "opencode") return opencodeLog(id);
  if (agent === "antigravity") return antigravityLog(id);
  const { dir, extra, name } = logPattern(agent, id);
  const args = [dir, ...extra, "-name", name];
  try {
    const found = (await exec("find", args)).stdout.split("\n").filter((p) => isLogOf(agent, id, p));
    if (found.length < 2) return found[0] ?? null;
    return largestFile((await exec("stat", ["-f", "%z %N", ...found])).stdout);
  } catch { return null; }
}

export async function fileSize(path) {
  try {
    const r = await exec("stat", ["-f", "%z", path], LOOK_WAIT);
    const n = Number(r.stdout.trim());
    return r.code === 0 && Number.isFinite(n) ? n : null;
  } catch { return null; }
}

export async function fileWrittenAt(path) {
  try {
    const r = await exec("stat", ["-f", "%Fm", path], LOOK_WAIT);
    const seconds = Number(r.stdout.trim());
    return r.code === 0 && seconds > 0 ? Math.round(seconds * 1000) : null;
  } catch { return null; }
}

export async function readFromByte(path, oneBasedByte) {
  try {
    const r = await exec("tail", ["-c", `+${oneBasedByte}`, path], LOOK_WAIT);
    return r.code === 0 ? r.stdout : null;
  } catch { return null; }
}

export async function readRange(path, start, size) {
  const r = await exec("sh", ["-c", 'tail -c "+$1" "$3" | head -c "$2"', "sh", String(start + 1), String(size - start), path], LOOK_WAIT);
  if (r.code !== 0) throw new Error(`read ${r.code}: ${r.stderr.trim()}`);
  return r.stdout;
}

export async function readFirstLine(path, cap) {
  try {
    const r = await exec("sh", ["-c", 'head -c "$1" "$2" | head -n 1', "sh", String(cap), path], LOOK_WAIT);
    return r.code === 0 ? r.stdout.split("\n")[0] : "";
  } catch { return ""; }
}

function agentPid(term) {
  const pid = term.foreground?.pid;
  const kind = logAgentOf(term);
  if (term.parent || !kind || term.labels?.["revive.session"] || !pid) return null;
  return { pid, kind };
}

async function boundSession(term, pid, bindings, run) {
  if (!bindings?.[term.address]) return null;
  try {
    const on = term.address.includes("/") ? term.address.split("/")[0] : null;
    const r = await run("env", PROCESS_START_ARGS(pid), { on });
    const b = restoreBinding(bindings, term, processStartMs(r.stdout));
    return b ? b.id : null;
  } catch { return null; }
}

async function claudeSession(pid, read) {
  try {
    const id = JSON.parse((await read(`${home()}/.claude/sessions/${pid}.json`)) ?? "").sessionId;
    return typeof id === "string" && id ? id : null;
  } catch { return null; }
}

async function sessionOfPid(term, p, bindings, run, read) {
  if (p.kind === "claude") return claudeSession(p.pid, read);
  if (p.kind === "opencode") return (await boundSession(term, p.pid, bindings, run)) ?? opencodeSession(term, p.pid);
  if (p.kind === "antigravity") return antigravitySession(term, p.pid);
  return boundSession(term, p.pid, bindings, run);
}

export async function pidSessions({ terms = terminals(), bindings = shared(BINDINGS), run = exec, read = readText } = {}) {
  const out = {};
  for (const term of terms) {
    const p = agentPid(term);
    if (!p) continue;
    const id = await sessionOfPid(term, p, bindings, run, read);
    if (id) out[p.pid] = id;
  }
  return out;
}

async function opencodeSession(term, pid) {
  const cwd = term.foreground?.cwd ?? term.cwd ?? null;
  return sessionIdLookup({ pid, address: term.address, agent: "opencode", cwd, dir: cwd });
}
