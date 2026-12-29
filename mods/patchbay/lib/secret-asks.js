export const MAX_ASK_WINDOWS = 3;
export const CLOSED_MEMORY = 16;
export const ASK_ID = /^[0-9a-f]{32}$/;
export const ASK_CHOICES = ["once", "always", "no"];

const NAME = /^[A-Z][A-Z0-9_]{0,63}$/;
const MAX_NAMES = 32;
export const COMMAND_CHARS = 4096;
const TEXT_CHARS = 200;
const PATH_CHARS = 1024;
const HIDDEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

const isObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const shown = (v, limit) => v.replace(HIDDEN, "").slice(0, limit);
const CUT_MARK = "\u2026";
const shownCut = (v, limit) => {
  const chars = Array.from(v.replace(HIDDEN, ""));
  return chars.length > limit ? `${chars.slice(0, limit - 1).join("")}${CUT_MARK}` : chars.join("");
};
const cutText = (v, limit) => (typeof v === "string" ? shownCut(v, limit) : null);
const TAB_MARK = "\u21E5";
const BREAK_MARK = "\u21B5";
const markBreaks = (v) => (typeof v === "string" ? v.replace(/\t/g, TAB_MARK).replace(/\r\n|\n|\r/g, BREAK_MARK) : v);

function textOf(v, limit) {
  return typeof v === "string" ? shown(v, limit) : null;
}

function optionalText(v, read = (x) => textOf(x, TEXT_CHARS)) {
  if (v === null || v === undefined) return { ok: true, value: null };
  const value = read(v);
  return { ok: value !== null, value: value || null };
}

function namesOf(v) {
  if (!Array.isArray(v) || !v.length || v.length > MAX_NAMES) return null;
  return v.every((n) => typeof n === "string" && NAME.test(n)) ? [...v] : null;
}

const idOk = (json) => typeof json.id === "string" && ASK_ID.test(json.id);
const flagsOk = (json) => typeof json.changed === "boolean" && typeof json.allowAlways === "boolean";
const atOk = (json) => typeof json.at === "number" && Number.isFinite(json.at);

function shownFields(json) {
  const project = optionalText(json.project);
  const terminal = optionalText(json.terminal);
  const interpreter = optionalText(json.interpreter, (x) => cutText(x, PATH_CHARS));
  const command = cutText(markBreaks(json.command), COMMAND_CHARS);
  const file = cutText(json.file, PATH_CHARS);
  const machine = textOf(json.machine, TEXT_CHARS);
  if (!project.ok || !terminal.ok || !interpreter.ok || command === null || file === null || machine === null) return null;
  return { command, file, interpreter: interpreter.value, machine, project: project.value, terminal: terminal.value };
}

export function cleanAsk(json) {
  if (!isObject(json) || !idOk(json) || !flagsOk(json) || !atOk(json)) return null;
  const variables = namesOf(json.names);
  const fields = shownFields(json);
  if (!variables || !fields) return null;
  return { id: json.id, at: json.at, variables, ...fields, changed: json.changed, allowAlways: json.allowAlways };
}

export function askSession(ask, terminals) {
  if (!ask?.terminal) return null;
  return (terminals ?? []).find((x) => typeof x?.address === "string" && x.address.endsWith(`/${ask.terminal}`)) ?? null;
}

function projectName(config, id) {
  if (!id) return null;
  for (const world of config?.worlds ?? []) {
    const project = world.projects.find((p) => p.id === id);
    if (project) return project.name ?? project.id;
  }
  return null;
}

export function askModel(ask, { session, config }, tr) {
  const where = `${tr("secret.ask.thisMac")} · ${projectName(config, ask.project) ?? tr("secret.ask.noProject")}`;
  return { id: ask.id, name: session?.name || tr("secret.ask.outside"), state: session?.state ?? "idle", program: session?.program ?? null,
    where, command: ask.command, file: ask.file, interpreter: ask.interpreter ?? null, variables: ask.variables, changed: ask.changed,
    allowAlways: ask.allowAlways, machine: ask.machine };
}

export const askNotice = (m) => `${m.variables.join(", ")} · ${m.command}`;

export const waitingAsks = (asks, open, dismissed) => asks.filter((a) => !open.has(a.id) && !dismissed.has(a.id)).sort((a, b) => a.at - b.at);

export const MAX_TOKEN_CHARS = 64;

const pieces = (chars) => Array.from({ length: Math.ceil(chars.length / MAX_TOKEN_CHARS) }, (_, i) => chars.slice(i * MAX_TOKEN_CHARS, (i + 1) * MAX_TOKEN_CHARS).join(""));

export function splitTokens(text) {
  const lines = [];
  let line = [];
  const flush = () => { if (line.length) lines.push(line.join(" ")); line = []; };
  for (const word of text.split(" ")) {
    const chars = Array.from(word);
    if (chars.length <= MAX_TOKEN_CHARS) { line.push(word); continue; }
    flush();
    lines.push(...pieces(chars));
  }
  flush();
  return lines;
}
