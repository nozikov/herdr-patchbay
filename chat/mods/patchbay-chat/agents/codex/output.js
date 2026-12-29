import { parse } from "../words.js";

const SCRIPT_HEAD = /^Script (completed|failed|running with cell ID \S+)\nWall time [\d.]+ seconds\nOutput:\n?$/;
const TERMINAL_HEAD = /^(?:Chunk ID: \S+\n)?Wall time: [\d.]+ seconds\nProcess (?:exited with code (-?\d+)|running with session ID \d+)\n(?:Original token count: \d+\n)?Output:\n?/;
const SHELL_HEAD = /^Exit code: (-?\d+)\nWall time: [\d.]+ seconds\n(?:Total output lines: \d+\n)?Output:\n?/;
const SHORTENED_HEAD = /^(?:Warning: truncated output \(original token count: \d+\)\nTotal output lines: \d+\n\n)+/;
const SCRIPT_ERROR = /^Script error:/;
const TERMINAL_KEYS = new Set(["chunk_id", "wall_time_seconds", "exit_code", "original_token_count", "session_id", "output"]);
const SHELL_KEYS = new Set(["exit_code", "duration_seconds"]);
const CUT_ESCAPE = /(?<=^|[^\\])((?:\\\\)*)\\(?:u[\da-fA-F]{0,3})?$/;
const WORDS_PART = /"type":"input_text","text":"([^"\\]*(?:\\[\s\S][^"\\]*)*)/g;
const WORDS_ALONE = /"output":"([^"\\]*(?:\\[\s\S][^"\\]*)*)/;

const isObject = (o) => Boolean(o) && typeof o === "object" && !Array.isArray(o);
const onlyKeys = (o, known) => Object.keys(o).every((k) => known.has(k));
const uncut = (text, end) => parse(text + end) ?? parse(text.replace(CUT_ESCAPE, "$1") + end);
const wordsOf = (text) => text.replace(SHORTENED_HEAD, "");
const ended = (text, code) => (code ? `Exit code ${code}\n${wordsOf(text)}` : wordsOf(text));

function ofTerminal(o) {
  const known = isObject(o) && typeof o.output === "string" && "chunk_id" in o && "wall_time_seconds" in o && onlyKeys(o, TERMINAL_KEYS);
  return known ? ended(o.output, o.exit_code) : null;
}

function ofShell(o) {
  const known = isObject(o) && typeof o.output === "string" && isObject(o.metadata) && "exit_code" in o.metadata
    && Object.keys(o).length === 2 && onlyKeys(o.metadata, SHELL_KEYS);
  return known ? ended(o.output, o.metadata.exit_code) : null;
}

const objectIn = (text, cut) => (text.startsWith("{") ? parse(text) ?? (cut ? uncut(text, '"}') : null) : null);

function direct(text, cut) {
  const o = objectIn(text, cut), said = ofTerminal(o) ?? ofShell(o);
  if (said !== null) return said;
  const head = TERMINAL_HEAD.exec(text) ?? SHELL_HEAD.exec(text);
  return head ? ended(text.slice(head[0].length), Number(head[1] ?? 0)) : wordsOf(text);
}

function ofScript([head, ...rest], cut) {
  const state = SCRIPT_HEAD.exec(head)?.[1];
  const parts = rest.map((text, i) => ({ text, said: ofTerminal(objectIn(text, cut && i === rest.length - 1)) }));
  const texts = parts.map((p) => p.said ?? wordsOf(p.text));
  if (state === "failed" && !texts.some((t) => SCRIPT_ERROR.test(t))) texts.push("Script failed");
  const kept = texts.filter((t, i) => t.trim() || typeof parts[i]?.said === "string");
  return { texts: kept, commands: kept.length > 0 && parts.every((p) => p.said !== null) && kept.length === parts.length };
}

function ofParts(texts, cut) {
  return SCRIPT_HEAD.test(texts[0] ?? "") ? ofScript(texts, cut) : null;
}

function ofCutLine(line) {
  const texts = [...line.matchAll(WORDS_PART)].map((m) => uncut(`"${m[1]}`, '"') ?? m[1]);
  if (texts.length) return ofParts(texts, true);
  const alone = WORDS_ALONE.exec(line)?.[1];
  return alone === undefined ? null : { texts: [direct(uncut(`"${alone}`, '"') ?? alone, true)], commands: false };
}

export function outputs(line) {
  const l = parse(line);
  if (!l) return ofCutLine(line);
  const o = l.payload?.output;
  if (typeof o === "string") return { texts: [direct(o, false)], commands: false };
  if (!Array.isArray(o)) return null;
  return ofParts(o.filter((b) => b?.type === "input_text" && typeof b.text === "string").map((b) => b.text), false);
}
