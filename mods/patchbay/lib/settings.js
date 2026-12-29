import { editConfig, assertJson } from "./json-edit.js";
import { stackActive } from "./view.js";
import { FIRST_MESSAGE_KEYS } from "./trackers.js";
import { COORDINATOR_DEFAULTS } from "./coordinator-settings.js";

const COORDINATOR_OWN_KEYS = Object.keys(COORDINATOR_DEFAULTS).filter((key) => key !== "agentChosen");

const del = (raw, path) => editConfig(raw, path, undefined);
const SIDEBAR_SCHEMA_KEYS = ["expandOnlyCurrent", "hidePreviews", "startTab", "queueOrder", "grouping", "highlightUntilOpened"];
const CHAT_SCHEMA_KEYS = ["defaultView", "defaultModel", "defaultEffort", "quickAsks", "linkBrowsers"];

const isPlain = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

function resetProjects(out, i, projects) {
  let next = out;
  projects.forEach((p, j) => {
    if (isPlain(p)) next = del(next, ["worlds", i, "projects", j, "grouping"]);
  });
  return next;
}

function resetWorlds(raw) {
  const worlds = JSON.parse(raw).worlds;
  if (!Array.isArray(worlds)) return raw;
  let out = raw;
  worlds.forEach((w, i) => {
    if (!isPlain(w)) return;
    out = del(out, ["worlds", i, "collapsed"]);
    if (Array.isArray(w.projects)) out = resetProjects(out, i, w.projects);
  });
  return out;
}

export function resetSection(raw, section) {
  switch (section) {
    case "general": return ["language", "density", "startup", "sleepAfter"].reduce((t, k) => del(t, [k]), raw);
    case "sidebar": return SIDEBAR_SCHEMA_KEYS.reduce((t, k) => del(t, ["sidebar", k]), raw);
    case "chat": return CHAT_SCHEMA_KEYS.reduce((t, k) => del(t, ["chat", k]), del(raw, ["defaultAgent"]));
    case "coordinator": return COORDINATOR_OWN_KEYS.reduce((t, k) => del(t, ["coordinator", k]), raw);
    case "starts": return del(raw, ["sessionStarts"]);
    case "trackers": return [["freshDays"], ["refresh"], ...FIRST_MESSAGE_KEYS.map((k) => ["messages", k])].reduce((t, k) => del(t, ["trackers", ...k]), raw);
    case "notifications": assertJson(raw); return ["keep", "merge"].reduce((t, k) => del(t, ["notices", k]), raw);
    case "worlds": return resetWorlds(raw);
    default: return raw;
  }
}

const APPEARANCES = ["system", "light", "dark"];
const SOUND_KEYS = ["enabled", "done", "blocked"];

function editAppearance(raw, appearance) {
  if (appearance === undefined) return raw;
  if (!APPEARANCES.includes(appearance)) throw new Error(`appearance ${appearance}`);
  return editConfig(raw, ["appearance"], appearance === "system" ? undefined : appearance);
}

function checkSound(k, v) {
  if (!SOUND_KEYS.includes(k)) throw new Error(`sounds.${k}`);
  if (v === undefined) return;
  if (k === "enabled" ? typeof v !== "boolean" : v !== null && (typeof v !== "string" || v === "")) throw new Error(`sounds.${k}`);
}

function editSounds(raw, sounds) {
  if (sounds === undefined) return raw;
  if (sounds === null || typeof sounds !== "object") throw new Error("sounds");
  let out = raw;
  for (const [k, v] of Object.entries(sounds)) {
    checkSound(k, v);
    if (v !== undefined) out = editConfig(out, ["sounds", k], v === null ? undefined : v);
  }
  return out;
}

export const flippedAppearance = (appDark) => (appDark === false ? "dark" : "light");

export function editHerdrSettings(raw, { appearance, sounds } = {}) {
  const out = editSounds(editAppearance(raw, appearance), sounds);
  assertJson(out);
  return out;
}

const message = (e) => String(e?.message ?? e);

export async function writeWithRetry({ read, write, edit, before, tries = 3 }) {
  let error = "not written";
  for (let n = 1; n <= tries; n++) {
    let current, next;
    try {
      current = await read();
      next = edit(current);
      if (next !== current && typeof next !== "string") throw new Error("edit gave no text");
    } catch (e) { return { ok: false, error: message(e), tries: n }; }
    if (next === current) return { ok: true, changed: false, text: current, tries: n };
    try {
      if (before) await before(current);
      await write(next, current);
      return { ok: true, changed: true, text: next, tries: n };
    } catch (e) { error = message(e); }
  }
  return { ok: false, error, tries };
}

export function fromEmpty(edit) {
  return (raw) => {
    if (raw !== null) return edit(raw);
    const out = edit(EMPTY);
    return out === EMPTY ? null : out;
  };
}
const EMPTY = "{}\n";

export const signalAt = (prev, now) => Math.max(now, Number.isFinite(prev) ? prev + 1 : 0);

export const configStart = (signal) => (Number.isFinite(signal?.at) ? signal.at : 0);

export function configDue(signal, seenAt) {
  const at = signal?.at;
  if (!Number.isFinite(at) || at <= seenAt) return { reload: false, at: seenAt };
  return { reload: true, at };
}

export const SECTION_IDS = Object.freeze(["general", "sidebar", "worlds", "trackers", "secrets", "notifications", "chat", "coordinator", "starts", "shortcuts"]);
export const sectionOr = (id) => (SECTION_IDS.includes(id) ? id : "general");

export function configFileOpen(tree, path, now) {
  if (stackActive(tree, "panel-body") === null) return null;
  return {
    runs: [["layout.select", { stack: "panel-body", child: "files" }], ["layout.show", { id: "panel" }]],
    post: { path, at: now },
  };
}

export const UNDO_STALE = "config.json changed since the reset";
export function undoReset(before, after) {
  return (raw) => {
    if (raw !== after) throw new Error(UNDO_STALE);
    return before;
  };
}

export const SIDEBAR_MIN = 44, SIDEBAR_MAX = 480, SIDEBAR_DEFAULT = 288;
export function clampWidth(v) {
  const s = typeof v === "string" ? v.trim() : v;
  if (s === "" || s === null || (typeof s !== "number" && typeof s !== "string")) return null;
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, Math.round(n)));
}
export function sidebarWidthPlan(px, wide) {
  if (!Number.isFinite(px)) return null;
  return Number.isFinite(wide) ? { wide: px } : { resize: px };
}

export function appearanceOf(raw) {
  try {
    const a = JSON.parse(raw)?.appearance;
    return a === "light" || a === "dark" ? a : "system";
  } catch { return "system"; }
}

export function soundsOf(raw) {
  let s = null;
  try { s = JSON.parse(raw)?.sounds; } catch {}
  const o = s !== null && typeof s === "object" && !Array.isArray(s) ? s : {};
  const file = (v) => (typeof v === "string" && v ? v : null);
  return { enabled: o.enabled !== false, done: file(o.done), blocked: file(o.blocked) };
}

export function soundPick(r) {
  if (!Array.isArray(r?.paths)) return { error: "settings.notif.err.pick" };
  const first = r.paths[0];
  if (first === undefined) return null;
  return first.startsWith("/") && /\.mp3$/i.test(first) ? { path: first } : { error: "settings.notif.err.mp3" };
}
