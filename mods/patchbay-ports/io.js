import { LSOF_LISTEN_ARGS, lsofCwdArgs, psArgs, parseListeners, parseCwds, parseProcs } from "./lib/scan.js";
import { portsOf } from "./lib/owner.js";

export const SHARED_KEY = "patchbay.ports";
export const SCAN_EVERY = 10000;

const OPTIONS = { timeout: 5000 };

async function attempt(exec, command, args) {
  try {
    return (await exec(command, args, OPTIONS)).stdout ?? "";
  } catch {
    return "";
  }
}

async function listenersOf(exec) {
  const result = await exec("lsof", LSOF_LISTEN_ARGS, OPTIONS);
  const out = result.stdout ?? "";
  if (result.code !== 0 && !out) {
    if (result.code === 1 && !result.stderr) return [];
    throw new Error(`lsof failed with code ${result.code}: ${result.stderr ?? ""}`);
  }
  return parseListeners(out);
}

export async function scan({ exec, terminals, tabs, worlds, home, known, agentKeys, agentNames }) {
  const listeners = await listenersOf(exec);
  const pids = [...new Set(listeners.map((l) => l.pid))];
  const fresh = pids.filter((pid) => !known.has(pid));
  const found = fresh.length ? parseCwds(await attempt(exec, "lsof", lsofCwdArgs(fresh))) : new Map();
  const procs = parseProcs(await attempt(exec, "ps", psArgs()));
  const cwds = new Map();
  for (const pid of pids) {
    const cwd = known.get(pid) ?? found.get(pid);
    if (cwd !== undefined) cwds.set(pid, cwd);
  }
  return { ports: portsOf({ listeners, cwds, procs, terminals, tabs, worlds, home, agentKeys, agentNames }), cwds };
}

async function runnableAgents(knownAgents) {
  try {
    return ((await knownAgents()) ?? []).filter((p) => p?.key && p.run?.length);
  } catch {
    return [];
  }
}

export async function agentsOf(knownAgents) {
  const programs = await runnableAgents(knownAgents);
  const names = programs.flatMap((p) => [p.key, p.run[0].split("/").pop()].map((program) => [program, p.name ?? p.key]));
  return { keys: new Set(programs.map((p) => p.key)), names: new Map(names) };
}

export function publish(next, { shared, setShared }) {
  if (JSON.stringify(shared(SHARED_KEY)) === JSON.stringify({ ports: next })) return false;
  setShared(SHARED_KEY, { ports: next });
  return true;
}

export const listenCheckArgs = (pid, port) => ["-nP", "-a", "-p", String(pid), `-iTCP:${port}`, "-sTCP:LISTEN", "-t"];

const isStoppable = (pid, port) => Number.isInteger(pid) && pid > 1 && Number.isInteger(port) && port > 0;

async function stillListens(exec, pid, port) {
  const out = await attempt(exec, "lsof", listenCheckArgs(pid, port));
  return out.split(/\s+/).includes(String(pid));
}

async function killIfListening(exec, { pid, port }) {
  if (!isStoppable(pid, port) || !(await stillListens(exec, pid, port))) return;
  await attempt(exec, "kill", [String(pid)]);
}

export async function stop(row, { exec, shared, setShared }) {
  await killIfListening(exec, row ?? {});
  const published = shared(SHARED_KEY)?.ports;
  const rows = Array.isArray(published) ? published : [];
  publish(rows.filter((r) => String(r?.pid) !== String(row?.pid)), { shared, setShared });
}
