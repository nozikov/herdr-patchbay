import { isBareId, isSessionId } from "./live.js";

const ROLLOUT_ID = /rollout-.*-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.jsonl$/;
const LOCK_PREFIX = "id:";
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/;
const OPENCODE_ARGS = { names: ["-s", "--session"], fresh: ["--fork"] };
const ANTIGRAVITY_ARGS = { names: ["--conversation", "--resume", "-r"], fresh: [] };
const ANTIGRAVITY_LOG = /\/brain\/([^/]+)\/\.system_generated\/logs\/transcript_full\.jsonl$/;
const PI_ARGS = { names: ["--session", "--session-id"], fresh: ["--fork", "--no-session"] };
const PI_MTIME_LINE = /^(\d+) (.+\.jsonl)$/;

export const knownId = (id) => (isSessionId(id) && !isBareId(id) ? id : null);

export function codexIdOf(found) {
  const s = String(found ?? "").trim();
  if (s.startsWith(LOCK_PREFIX)) return knownId(s.slice(LOCK_PREFIX.length));
  return knownId(ROLLOUT_ID.exec(s)?.[1] ?? null);
}

function sessionArg(argv, { names, fresh }) {
  const args = Array.isArray(argv) ? argv.map(String) : [];
  if (args.some((x) => fresh.includes(x))) return null;
  for (let i = 0; i < args.length; i++) {
    if (names.includes(args[i])) return args[i + 1] ?? null;
    const eq = names.find((n) => n.startsWith("--") && args[i].startsWith(`${n}=`));
    if (eq) return args[i].slice(eq.length + 1);
  }
  return null;
}

export const opencodeSessionArg = (argv) => knownId(sessionArg(argv, OPENCODE_ARGS));

export const piSessionArg = (argv) => knownId(UUID.exec(sessionArg(argv, PI_ARGS) ?? "")?.[0] ?? null);

export const antigravitySessionArg = (argv) => knownId(UUID.exec(sessionArg(argv, ANTIGRAVITY_ARGS) ?? "")?.[0] ?? null);

export const antigravityIdOf = (found) => knownId(ANTIGRAVITY_LOG.exec(String(found ?? "").trim())?.[1] ?? null);

export const piSessionDir = (cwd) => `--${String(cwd).replace(/^[/\\]/, "").replace(/[/\\:]/g, "-")}--`;

export function piRows(text, cwd) {
  const rows = [];
  for (const line of String(text ?? "").split("\n")) {
    const m = PI_MTIME_LINE.exec(line.trim());
    const id = m && UUID.exec(m[2].split("/").pop())?.[0];
    if (id) rows.push({ id, directory: cwd, updated: Number(m[1]) * 1000 });
  }
  return rows;
}

export function opencodeRows(text) {
  try {
    const rows = JSON.parse(String(text ?? "").trim() || "[]");
    return Array.isArray(rows) ? rows.filter((r) => r && typeof r.id === "string" && typeof r.directory === "string" && Number.isFinite(r.updated)) : [];
  } catch { return []; }
}

export function pickOnly(rows, { cwd, startedAt, rivals }) {
  if (rivals !== 1 || !cwd || !Number.isFinite(startedAt)) return null;
  const fresh = rows.filter((r) => r.directory === cwd && r.updated >= startedAt);
  return fresh.length === 1 ? knownId(fresh[0].id) : null;
}

export function pickLatest(rows, { cwd, startedAt, rivals }) {
  if (rivals !== 1 || !cwd || !Number.isFinite(startedAt)) return null;
  let best = null;
  for (const r of rows) if (r.directory === cwd && r.updated >= startedAt && (!best || r.updated > best.updated)) best = r;
  return knownId(best?.id ?? null);
}

const EXE = /\.exe$/;
const programName = (p) => (typeof p === "string" ? p.split("/").pop().replace(EXE, "") : "");
const termCwd = (t) => t?.foreground?.cwd ?? t?.cwd ?? null;
const isLiveTerm = (t) => Boolean(t) && (!t.state || t.state === "live");

export function runsAgent(t, agent) {
  if (t?.program?.key === agent) return true;
  const f = t?.foreground ?? {};
  return [f.name, f.argv?.[0], f.argv?.[1]].some((p) => programName(p) === agent);
}

export const sameAgentHere = (terms, agent, cwd) => (terms ?? []).filter((t) => isLiveTerm(t) && termCwd(t) === cwd && runsAgent(t, agent)).length;
