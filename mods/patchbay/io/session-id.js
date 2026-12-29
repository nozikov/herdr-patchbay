import { exec, home, terminals } from "herdr";
import { PROCESS_START_ARGS, processStartMs } from "../lib/binding.js";
import { codexIdOf, opencodeSessionArg, opencodeRows, piSessionArg, piSessionDir, piRows, pickLatest, pickOnly, sameAgentHere } from "../lib/session-id.js";
import { heldConversation } from "./antigravity-id.js";

const LOOKUP_TIMEOUT_MS = 5000;
const OPENCODE_DB = () => `${home()}/.local/share/opencode/opencode.db`;
const OPENCODE_TABLES = "SELECT name FROM sqlite_master WHERE type = 'table';";
const OPENCODE_ROOTS_SINCE = (table, ms) => `SELECT id, directory, time_updated AS updated FROM ${table} WHERE parent_id IS NULL AND time_updated >= ${Math.floor(ms)}`;
const NOT_IN_V2 = " AND id NOT IN (SELECT id FROM session_v2)";
const PI_SESSIONS = (cwd) => `${home()}/.pi/agent/sessions/${piSessionDir(cwd)}`;
const MTIMES = 'for f in "$1"/*.jsonl; do [ -f "$f" ] && { stat -f "%m %N" "$f" 2>/dev/null || stat -c "%Y %n" "$f"; }; done; true';
const onHost = (address) => (String(address).includes("/") ? String(address).split("/")[0] : null);

export const find = `
pid="$1"
names() {
  if [ -d "/proc/$pid/fd" ]; then
    for p in $(echo "$1" | tr ',' ' '); do for d in /proc/$p/fd/*; do readlink "$d"; done; done 2>/dev/null
  else
    lsof -nP -p "$1" -Fn 2>/dev/null | sed -n 's/^n//p'
  fi
}
pick() {
  awk '/\\/rollout-.*\\.jsonl$/ { if (!r) r = $0 }
    /\\/thread-writer-locks\\/[^\\/]*\\.lock$/ { if (!l) l = $0 }
    END { if (r) print r; else if (l) { sub(/.*\\//, "", l); sub(/\\.lock$/, "", l); print "id:" l } }'
}
out=$(names "$pid" | pick)
[ -n "$out" ] && { echo "$out"; exit 0; }
kids=$(ps -axo pid=,ppid= 2>/dev/null | awk -v root="$pid" '{ kid[$2] = kid[$2] " " $1 }
  END { n = split(kid[root], q, " "); for (i = 1; i <= n; i++) { printf "%s%s", (i > 1 ? "," : ""), q[i]; m = split(kid[q[i]], c, " "); for (j = 1; j <= m; j++) q[++n] = c[j] } }')
[ -n "$kids" ] && names "$kids" | pick
true`;

async function codexId(a) {
  const r = await exec("sh", ["-c", find, "patchbay", String(a.pid)], { on: onHost(a.address), timeout: LOOKUP_TIMEOUT_MS });
  return r.code === 0 ? codexIdOf(r.stdout) : null;
}

async function startedAt(pid) {
  const r = await exec("env", PROCESS_START_ARGS(pid), { timeout: LOOKUP_TIMEOUT_MS });
  return r.code === 0 ? processStartMs(r.stdout) : NaN;
}

async function opencodeAnswer(sql) {
  const r = await exec("sqlite3", ["-readonly", "-json", OPENCODE_DB(), sql], { timeout: LOOKUP_TIMEOUT_MS });
  return r.code === 0 ? r.stdout : null;
}

function opencodeSql(tables, since) {
  const fresh = tables.has("session_v2") ? [OPENCODE_ROOTS_SINCE("session_v2", since)] : [];
  if (tables.has("session")) fresh.push(OPENCODE_ROOTS_SINCE("session", since) + (fresh.length ? NOT_IN_V2 : ""));
  return fresh.join(" UNION ALL ");
}

async function opencodeRowsSince(since) {
  const named = await opencodeAnswer(OPENCODE_TABLES);
  const sql = opencodeSql(new Set(String(named ?? "").match(/\w+/g)), since);
  return sql ? opencodeRows(await opencodeAnswer(sql)) : [];
}

async function piRowsOf(_since, cwd) {
  const r = await exec("sh", ["-c", MTIMES, "patchbay", PI_SESSIONS(cwd)], { timeout: LOOKUP_TIMEOUT_MS });
  return r.code === 0 ? piRows(r.stdout, cwd) : [];
}

async function latestSince(a, pick, namedIn, rowsOf) {
  if (onHost(a.address)) return null;
  const terms = terminals() ?? [];
  const term = terms.find((t) => t.address === a.address);
  const named = namedIn(term?.foreground?.argv);
  if (named) return named;
  const since = await startedAt(a.pid);
  const cwd = a.dir ?? a.cwd;
  if (!Number.isFinite(since) || !cwd) return null;
  return pick(await rowsOf(since, cwd), { cwd, startedAt: since, rivals: Math.max(1, sameAgentHere(terms, a.agent, cwd)) });
}

const FINDERS = new Map([
  ["codex", (a) => codexId(a)],
  ["opencode", (a, pick) => latestSince(a, pick, opencodeSessionArg, opencodeRowsSince)],
  ["pi", (a, pick) => latestSince(a, pick, piSessionArg, piRowsOf)],
  ["antigravity", (a) => heldConversation(a)],
]);

function lookupWith(a, pick) {
  const finder = a && Number.isInteger(a.pid) ? FINDERS.get(a.agent) : null;
  if (!finder) return null;
  return finder(a, pick).catch(() => null);
}

export const sessionIdLookup = (a) => lookupWith(a, pickLatest);

export const sessionIdSure = (a) => lookupWith(a, pickOnly);
