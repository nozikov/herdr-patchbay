import * as fs from "fs/promises";
import { exec } from "herdr";
import { ASK_ID, ASK_CHOICES, cleanAsk } from "../lib/secret-asks.js";
import { JOURNAL_LIMIT, failure, parseSecrets, parseJournal, parseVars, utf8Bytes, validName, valueFileName, varValueProblem } from "../lib/secrets-page.js";
import { dataFile } from "./data.js";

const ANSWER_TIMEOUT_MS = 130000;
const LIST_TIMEOUT_MS = 5000;
const PLAIN_CALL_TIMEOUT_MS = 15000;
const LIST_MAX_CHARS = 4194304;
const ANSWERED_ELSEWHERE = 75;
const VARS_OFF_EXIT = 77;
const VALUE_STDIN = "--value-stdin";
const PROGRAM = "patchbay-secret";
const PROGRAM_DIR = "secrets/bin/Patchbay.app/Contents/MacOS";
const PROJECT_ID = /^[^\s,-][^\s,]{0,63}$/u;
const GRANT_ID = /^[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}$/i;
const VALUE_FILE = /^value-[0-9a-f]{32}\.tmp$/;
const MAKE_PRIVATE_FILE = 'umask 077; mkdir -p "${1%/*}" && set -C && : > "$1"';
const RUN_WITH_FILE_AS_STDIN = 'f=$1; shift; [ -f "$f" ] && [ ! -h "$f" ] && [ -O "$f" ] || exit 70; exec <"$f" || exit 70; rm -f "$f"; exec "$@"';
const VALUE_LIMIT_BYTES = 16 * 1024;
const INVALID = { error: "invalid" };
const FAILED = { error: "failed" };

export const askDir = () => dataFile("secret-asks");
export const secretBin = () => dataFile(`${PROGRAM_DIR}/${PROGRAM}`);
const valueDir = () => dataFile("secrets");

export async function hasIssuer() {
  const names = await fs.readdir(dataFile(PROGRAM_DIR)).catch(() => []);
  return names.includes(PROGRAM);
}

export async function listAsks() {
  const r = await exec(secretBin(), ["asks"], { timeout: LIST_TIMEOUT_MS });
  if (r.code !== 0) throw new Error(`patchbay-secret asks exited ${r.code}`);
  if (r.stdout.length > LIST_MAX_CHARS) throw new Error("patchbay-secret asks printed too much");
  const json = JSON.parse(r.stdout);
  if (json?.ok !== true || !Array.isArray(json.asks)) throw new Error("patchbay-secret asks gave no list");
  return json.asks.map(cleanAsk).filter(Boolean);
}

export async function askPending(id) {
  try { return (await listAsks()).some((a) => a.id === id); } catch { return false; }
}

export async function answerAsk(id, choice) {
  if (!ASK_ID.test(id) || !ASK_CHOICES.includes(choice)) return { ok: false };
  try {
    const r = await exec(secretBin(), ["answer", id, choice], { timeout: ANSWER_TIMEOUT_MS });
    return { ok: r.code === 0, answered: r.code === ANSWERED_ELSEWHERE };
  } catch { return { ok: false }; }
}

const langArg = (lang) => ["--lang", lang === "ru" ? "ru" : "en"];
const validProjects = (ids) => Array.isArray(ids) && ids.every((id) => typeof id === "string" && PROJECT_ID.test(id));
const asStored = (value) => value.replace(/\n$/, "").replace(/\r$/, "");
const validValue = (value) => {
  if (typeof value !== "string") return false;
  const bytes = utf8Bytes(asStored(value));
  return bytes > 0 && bytes <= VALUE_LIMIT_BYTES;
};

async function called(run, read, readAlso = () => null) {
  try {
    const r = await run();
    if (r.code === 0) return read(r.stdout);
    return readAlso(r) ?? { error: failure(r.code, r.stderr) };
  } catch { return FAILED; }
}

const done = () => ({ ok: true });
const program = (args, timeout) => () => exec(secretBin(), args, { timeout });
const parsedAs = (key, parse) => (stdout) => {
  const found = parse(stdout);
  return found ? { [key]: found } : FAILED;
};

export const secretsList = () => called(program(["list"], PLAIN_CALL_TIMEOUT_MS), parsedAs("secrets", parseSecrets));

const varsOf = (stdout) => parseVars(stdout) ?? FAILED;
const offReply = (r) => {
  if (r.code !== VARS_OFF_EXIT) return null;
  const found = parseVars(r.stdout);
  return found?.off ? found : null;
};

export const varsList = () => called(program(["vars"], PLAIN_CALL_TIMEOUT_MS), varsOf, offReply);

export function secretsJournal(limit = JOURNAL_LIMIT) {
  const n = Number.isInteger(limit) && limit >= 0 ? limit : JOURNAL_LIMIT;
  return called(program(["journal", "--limit", String(n)], PLAIN_CALL_TIMEOUT_MS), parsedAs("lines", parseJournal));
}

export async function secretShow(name, lang) {
  if (!validName(name)) return INVALID;
  const withoutLastNewline = (stdout) => ({ value: stdout.endsWith("\n") ? stdout.slice(0, -1) : stdout });
  return called(program(["show", name, "--pipe", ...langArg(lang)], ANSWER_TIMEOUT_MS), withoutLastNewline);
}

export async function secretRemove(name, lang) {
  if (!validName(name)) return INVALID;
  return called(program(["remove", name, ...langArg(lang)], ANSWER_TIMEOUT_MS), done);
}

export async function secretProjects(name, projectIds, lang) {
  if (!validName(name) || !validProjects(projectIds)) return INVALID;
  return called(program(["projects", name, projectIds.join(","), ...langArg(lang)], ANSWER_TIMEOUT_MS), done);
}

export async function grantRevoke(id) {
  if (typeof id !== "string" || !GRANT_ID.test(id)) return INVALID;
  return called(program(["revoke", id], PLAIN_CALL_TIMEOUT_MS), done);
}

const makePrivateFile = async (file) => (await exec("sh", ["-c", MAKE_PRIVATE_FILE, "x", file], { timeout: LIST_TIMEOUT_MS })).code === 0;

async function withValueFile(value, args) {
  const file = `${valueDir()}/${valueFileName()}`;
  try {
    if (!(await makePrivateFile(file))) return FAILED;
    await fs.writeFile(file, value);
    return await called(() => exec("sh", ["-c", RUN_WITH_FILE_AS_STDIN, "x", file, secretBin(), ...args], { timeout: ANSWER_TIMEOUT_MS }), done);
  } catch {
    return FAILED;
  } finally {
    try { await fs.unlink(file); } catch {}
    try { await exec("rm", ["-f", file], { timeout: LIST_TIMEOUT_MS }); } catch {}
  }
}

export async function secretAdd(name, value, projectIds, lang) {
  const ids = projectIds ?? [];
  if (!validName(name) || !validValue(value) || !validProjects(ids)) return INVALID;
  const projects = ids.length ? ["--projects", ids.join(",")] : [];
  return withValueFile(value, ["add", name, VALUE_STDIN, ...langArg(lang), ...projects]);
}

export async function secretSet(name, value, lang) {
  if (!validName(name) || !validValue(value)) return INVALID;
  return withValueFile(value, ["set", name, VALUE_STDIN, ...langArg(lang)]);
}

const validVar = (name, value) => validName(name) && typeof value === "string" && !varValueProblem(value);

const sendVar = (op) => async (name, value, lang) =>
  (validVar(name, value) ? withValueFile(value, [op, name, VALUE_STDIN, ...langArg(lang)]) : INVALID);

export const varAdd = sendVar("var-add");
export const varSet = sendVar("var-set");

export async function varRemove(name, lang) {
  if (!validName(name)) return INVALID;
  return called(program(["var-remove", name, ...langArg(lang)], ANSWER_TIMEOUT_MS), done);
}

export async function sweepValueFiles() {
  try {
    for (const name of await fs.readdir(valueDir())) {
      if (VALUE_FILE.test(name)) { try { await fs.unlink(`${valueDir()}/${name}`); } catch {} }
    }
  } catch {}
}

export const secretCalls = (langOf) => ({
  hasIssuer, secretsList, secretsJournal, grantRevoke, sweepValueFiles, varsList,
  varAdd: (name, value) => varAdd(name, value, langOf()),
  varSet: (name, value) => varSet(name, value, langOf()),
  varRemove: (name) => varRemove(name, langOf()),
  secretAdd: (name, value, projectIds) => secretAdd(name, value, projectIds, langOf()),
  secretSet: (name, value) => secretSet(name, value, langOf()),
  secretShow: (name) => secretShow(name, langOf()),
  secretRemove: (name) => secretRemove(name, langOf()),
  secretProjects: (name, projectIds) => secretProjects(name, projectIds, langOf()),
});
