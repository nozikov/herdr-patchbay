import { dayOf } from "./status-days.js";

export const JOURNAL_LIMIT = 500;
const NAME = /^[A-Z][A-Z0-9_]{0,63}$/;
const EXIT_UNAVAILABLE = 69;
const EXIT_REFUSED = 77;
const REASONS = new Map([...["cancelled", "unknown", "exists", "unreadable", "invalid", "planted", "store", "off"].map((r) => [r, r]),
  ["no-secret", "noSecret"], ["last-secret", "lastSecret"]]);
const VAR_VALUE_LIMIT_BYTES = 16 * 1024;
const NOT_ONE_LINE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
const ISSUER_PROBLEMS = [
  ["is not running", "notRunning"],
  ["is not this program", "otherBuild"],
  ["runs in test mode", "testMode"],
];

const parseOk = (stdout) => {
  try {
    const out = JSON.parse(stdout);
    return out?.ok === true ? out : null;
  } catch {
    return null;
  }
};

const PREFIX = "patchbay-secret: ";
const CAP = { name: 64, project: 64, path: 200, machine: 64, short: 32 };

const clip = (value, cap) => (typeof value === "string" ? value.slice(0, cap) : "");
const isRecord = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const records = (value) => (Array.isArray(value) ? value.filter(isRecord) : []);
const finiteOr = (value, fallback) => (typeof value === "number" && Number.isFinite(value) ? value : fallback);

const grantOf = (g) => ({
  id: clip(g.id, CAP.name),
  file: clip(g.file, CAP.path),
  display: clip(g.display, CAP.path) || undefined,
  project: clip(g.project, CAP.project) || null,
});

const secretOf = (s) => ({
  name: clip(s.name, CAP.name),
  projects: (Array.isArray(s.projects) ? s.projects : []).map((p) => clip(p, CAP.project)).filter(Boolean),
  grants: records(s.grants).map(grantOf).filter((g) => g.id),
  lastGiven: finiteOr(s.lastGiven, null),
  unreadable: s.unreadable === true,
});

const byName = (a, b) => {
  if (a.name === b.name) return 0;
  return a.name < b.name ? -1 : 1;
};

export function parseSecrets(stdout) {
  const out = parseOk(stdout);
  if (!Array.isArray(out?.secrets)) return null;
  return records(out.secrets).map(secretOf).filter((s) => s.name).sort(byName);
}

const lineOf = (l) => ({
  at: finiteOr(l.at, 0),
  name: clip(l.name, CAP.name),
  command: clip(l.command, CAP.path),
  project: clip(l.project, CAP.project) || null,
  machine: clip(l.machine, CAP.machine),
  result: clip(l.result, CAP.short),
  reason: clip(l.reason, CAP.short) || null,
});

export function parseJournal(stdout) {
  const out = parseOk(stdout);
  if (!Array.isArray(out?.lines)) return null;
  return records(out.lines).map(lineOf).filter((l) => l.name).sort((a, b) => b.at - a.at);
}

const varOf = (x) => ({ name: x.name, value: x.value, changedAt: finiteOr(x.at, 0) });

export function parseVars(stdout) {
  const out = parseOk(stdout);
  if (!Array.isArray(out?.variables)) return null;
  const vars = records(out.variables).filter((x) => validName(x.name) && typeof x.value === "string").map(varOf).sort(byName);
  return { vars, off: out.off === true };
}

export const validName = (text) => typeof text === "string" && NAME.test(text);

export function addProblem(name, secrets, vars = []) {
  if (!validName(name)) return "invalid";
  const taken = secrets.some((s) => s.name === name && !s.unreadable) || vars.some((x) => x.name === name);
  return taken ? "exists" : null;
}

export function varNameProblem(name, vars, secrets) {
  if (!validName(name)) return "badName";
  return [...vars, ...secrets].some((x) => x.name === name) ? "exists" : null;
}

export function varValueProblem(text) {
  if (!text) return "empty";
  if (NOT_ONE_LINE.test(text)) return "oneLine";
  return utf8Bytes(text) > VAR_VALUE_LIMIT_BYTES ? "tooLong" : null;
}

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function homeAsTilde(text, home) {
  if (typeof home !== "string" || !home) return text;
  return text.replace(new RegExp(`(^|\\s)${escaped(home)}(?=/|\\s|$)`, "g"), "$1~");
}

export function grantLabel(grant, home) {
  const display = clip(grant?.display, CAP.path);
  return homeAsTilde(display || clip(grant?.file, CAP.path), home);
}

export const grantTip = (grant) => clip(grant?.file, CAP.path);

const shownKey = (grant) => `${clip(grant?.file, CAP.path)}\u0000${clip(grant?.display, CAP.path)}`;

export function shownGrants(grants) {
  const seen = new Set();
  return grants.filter((grant) => {
    const key = shownKey(grant);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export const secretMeta = (secret, _now) => ({ grants: shownGrants(secret.grants).length, lastGiven: secret.lastGiven });

export function journalDays(lines, now) {
  const days = [];
  for (const row of lines) {
    const day = dayOf(row.at, now);
    if (days.at(-1)?.day !== day) days.push({ day, rows: [] });
    days.at(-1).rows.push(row);
  }
  return days;
}

const refusalLine = (stderr) => {
  const lines = typeof stderr === "string" ? stderr.split("\n") : [];
  const found = lines.findLast((l) => l.startsWith(PREFIX));
  return found === undefined ? "" : found.slice(PREFIX.length).trim();
};

const refusalKey = (line) => {
  const reason = line.split(": ").at(-1).trim();
  return REASONS.get(reason) ?? "failed";
};

const issuerKey = (line) => ISSUER_PROBLEMS.find(([text]) => line.includes(text))?.[1] ?? "failed";

export function failure(code, stderr) {
  const line = refusalLine(stderr);
  if (code === EXIT_UNAVAILABLE) return issuerKey(line);
  if (code === EXIT_REFUSED) return refusalKey(line);
  return "failed";
}

const UTF8_LIMITS = [0x80, 0x800, 0x10000];

export function utf8Bytes(text) {
  let bytes = 0;
  for (const ch of text) {
    const point = ch.codePointAt(0);
    bytes += 1 + UTF8_LIMITS.filter((limit) => point >= limit).length;
  }
  return bytes;
}

const VALUE_FILE_HEX = 32;
const TIME_HEX = 12;
const RANDOM_CHUNK_HEX = 8;

const randomHex = (length) => {
  let hex = "";
  while (hex.length < length) hex += Math.floor(Math.random() * 2 ** 32).toString(16).padStart(RANDOM_CHUNK_HEX, "0");
  return hex.slice(0, length);
};

export const valueFileName = () =>
  `value-${Date.now().toString(16).padStart(TIME_HEX, "0").slice(-TIME_HEX)}${randomHex(VALUE_FILE_HEX - TIME_HEX)}.tmp`;
