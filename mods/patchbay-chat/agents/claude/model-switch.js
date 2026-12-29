import { seen } from "../screen-wait.js";
import { box, quiet, stopKeys } from "./screen.js";
import { modelIdOf } from "./config.js";

const LEVELS = Object.freeze(["low", "medium", "high", "xhigh", "max"]);
const COMMAND = "/model";
const OPEN_LIST = Object.freeze([...COMMAND, "enter"]);
const PANEL_TOP = /^\s*(?:▔{10,}|─{10,})$/;
const ROW = /^\s*(❯)?\s*(?:\d+\.|([▸▾]))\s+(\S.*?)(?:\s+✔)?(?:\s{2,}.*)?$/;
const EFFORT = /^\s*\S\s+(\w+) effort\b/;
const THIS_SESSION_ONLY = "s to use this session only";
const LIST_TITLE = "Select model";
const QUESTION_TITLE = "Switch model?";
const MENU_FEET = Object.freeze([
  /s to use this session only · enter to save · esc to cancel$/,
  /❯\s*[▸▾]\s+More models\b.* enter to (?:expand|collapse) · esc to cancel$/,
  /1\. Yes, switch to .* 2\. No, go back enter to confirm · esc to cancel$/,
]);
const PRESSES_MAX = 3;
const REDRAW_MS = 300;
const MOVED_WITHIN_MS = 1500;
const CLOSED_WITHIN_MS = 10000;
const LATE_MENU_MS = 10000;

function panel(text, title) {
  const lines = String(text ?? "").split("\n").map((l) => l.trimEnd());
  const top = lines.findLastIndex((l) => PANEL_TOP.test(l));
  const body = lines.slice(top + 1).filter((l) => l.trim());
  return top >= 0 && body[0]?.trim() === title && box(text) === null ? body : null;
}

const flat = (lines) => lines.map((l) => l.trim()).join(" ");

export function readPicker(text) {
  const body = panel(text, LIST_TITLE);
  if (!body) return null;
  const rows = body.map((l) => ROW.exec(l)).filter(Boolean).map(([, on, fold, name]) => ({ name, on: Boolean(on), fold: fold ?? null }));
  const at = rows.findIndex((r) => r.on);
  if (at < 0) return null;
  const effort = body.map((l) => EFFORT.exec(l)?.[1]).find(Boolean)?.toLowerCase() ?? null;
  return { rows, at, effort, sessionOnly: flat(body).includes(THIS_SESSION_ONLY) };
}

export function readSwitchQuestion(text) {
  const body = panel(text, QUESTION_TITLE);
  const yes = body?.map((l) => /^\s*❯\s*1\.\s+Yes, switch to (.+)$/.exec(l)?.[1]).find(Boolean);
  return yes?.trim() ?? null;
}

export function menuShown(text) {
  if (box(text) !== null) return null;
  if (panel(text, LIST_TITLE)) return "list";
  if (panel(text, QUESTION_TITLE)) return "question";
  const words = flat(String(text ?? "").split("\n").filter((l) => l.trim()));
  return MENU_FEET.some((foot) => foot.test(words)) ? "topless" : null;
}

export function readOutcome(text) {
  if (box(text) === null) return null;
  const lines = String(text).split("\n").map((l) => l.trimEnd());
  const from = lines.findLastIndex((l) => /^\s*⎿/.test(l));
  if (from < 0) return null;
  const end = lines.findIndex((l, i) => i > from && !l.trim());
  const said = flat(lines.slice(from, end < 0 ? undefined : end));
  return /^⎿\s+Set model to (.+?) for this session only\b/.exec(said)?.[1] ?? null;
}

async function pressUntil(io, stepsLeft, back, forth) {
  const left = (s) => stepsLeft(readPicker(s));
  for (let i = 0; i < PRESSES_MAX; i++) {
    const n = left(await io.read());
    if (n === null) return false;
    if (n === 0) return true;
    await io.keys(Array(Math.abs(n)).fill(n > 0 ? forth : back));
    await seen(io, (s) => left(s) === 0, MOVED_WITHIN_MS);
  }
  return left(await io.read()) === 0;
}

const rowsAway = (isTarget) => (p) => {
  const i = p?.rows.findIndex(isTarget) ?? -1;
  return i < 0 ? null : i - p.at;
};

const levelsAway = (effort) => (p) => {
  const now = LEVELS.indexOf(p?.effort), want = LEVELS.indexOf(effort);
  return now < 0 || want < 0 ? null : want - now;
};

async function toRow(io, name) {
  const named = (r) => !r.fold && r.name === name;
  const folded = (r) => r.fold === "▸";
  const p = readPicker(await io.read());
  if (p && !p.rows.some(named) && p.rows.some(folded)) {
    if (!await pressUntil(io, rowsAway(folded), "up", "down")) return false;
    await io.keys(["enter"]);
    if (!await seen(io, (s) => readPicker(s)?.rows.some(named))) return false;
  }
  return pressUntil(io, rowsAway(named), "up", "down");
}

async function chosen(io, { name, effort }) {
  if (!await toRow(io, name)) return false;
  if (effort && !await pressUntil(io, levelsAway(effort), "left", "right")) return false;
  const p = readPicker(await io.read());
  return Boolean(p?.sessionOnly) && p.rows[p.at].name === name && (!effort || p.effort === effort);
}

async function confirmed(io, name) {
  await io.keys(["s"]);
  await io.sleep(REDRAW_MS);
  const next = await seen(io, (s) => (readSwitchQuestion(s) ? { asks: readSwitchQuestion(s) } : readOutcome(s) && { set: readOutcome(s) }));
  if (next?.asks !== name) return next?.set === name;
  await io.keys(["enter"]);
  return Boolean(await seen(io, (s) => readOutcome(s) === name));
}

const unlessCut = (asked) => asked.catch(() => null);
const typedCommand = (text) => box(text) === COMMAND;

async function closeMenu(io, opened) {
  const waitFor = opened ? CLOSED_WITHIN_MS : LATE_MENU_MS;
  let was = opened;
  for (const start = io.now(); io.now() - start < waitFor;) {
    const text = await unlessCut(io.read()), shown = menuShown(text);
    if (shown) {
      was = true;
      await unlessCut(io.keys(["esc"]));
      await unlessCut(seen(io, (s) => menuShown(s) !== shown, MOVED_WITHIN_MS));
    } else if (was && box(text) !== null) return;
    else await io.sleep(REDRAW_MS);
  }
  if (typedCommand(await unlessCut(io.read()))) await unlessCut(io.keys(stopKeys.clear));
}

export async function switchModel(io, pick) {
  if (!quiet(await io.read())) return { ok: false, reason: "notReady" };
  let opened = false;
  try {
    await io.keys(OPEN_LIST);
    opened = Boolean(await seen(io, menuShown));
    const done = opened && Boolean(await seen(io, readPicker, MOVED_WITHIN_MS)) && await chosen(io, pick) && await confirmed(io, pick.name);
    if (!done) return { ok: false, reason: "notSwitched" };
  } finally {
    await closeMenu(io, opened);
  }
  const id = modelIdOf(pick.name) ?? pick.model;
  return { ok: true, meta: { model: id, alias: id, effort: pick.effort ?? null } };
}
