import "./stubs/hooks.mjs";
import { beforeEach, afterEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { state, reset, H, resetHost } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";
import { parseConfig } from "../lib/config.js";
import { placesOf } from "../lib/ideas-places.js";
import { t } from "../lib/i18n.js";

const { ideasView } = await import("../ui/ideas.js");
export const { default: Patchbay } = await import("../main.js");

export const dir = mkdtempSync(join(tmpdir(), "pb-ideasw-"));
export const data = join(dir, "data", "patchbay");
export const inbox = join(data, "ideas-inbox");
export const NOW = Date.now();
export const MIN = 60000;
export const CONFIG_JSON = { language: "en", worlds: [{ id: "sh", name: "Ashdown", hue: 305,
  projects: [{ id: "patrons", name: "patrons", type: "code-work", folder: "/w/patrons" },
    { id: "prints", name: "prints", type: "code-work", folder: "/w/prints" }] }] };
export const CONFIG = parseConfig(JSON.stringify(CONFIG_JSON), "/h");
export const IDEAS = [
  { id: "i2", title: "Cache the board", body: "Keep the last\nsnapshot  in memory", projectId: "patrons", session: "s1", at: NOW - 5 * MIN },
  { id: "i1", title: "Loose thought", body: "", projectId: null, session: null, at: NOW - 90 * MIN },
];
export const tk = tokens(true);
export const cx = { stop_propagation() {}, notify() {} };


let spawned = [], timers = [], running = new Set();
const track = (p) => { const held = Promise.resolve(p); running.add(held); const done = () => { running.delete(held); }; held.then(done, done); return p; };
export const SPAWN_WAIT = 2000;
export async function stillRunning(ms = SPAWN_WAIT) {
  let timer;
  const waited = new Promise((r) => { timer = setTimeout(r, ms); });
  await Promise.race([Promise.allSettled([...running]), waited]);
  clearTimeout(timer);
  return running.size;
}
export const forgetRunning = () => { running = new Set(); };
export const mkcx = () => ({ spawn: (f) => { const p = track(f(mkcx())); spawned.push(p); return p; }, timer: { every(_ms, f) { timers.push(f); }, after() {} },
  notify() {}, sleep: () => new Promise(() => {}), stop_propagation() {} });
export async function settle() { for (let i = 0; i < 50; i++) { await new Promise((r) => setImmediate(r)); if (!spawned.length) continue; const now = spawned; spawned = []; await Promise.all(now); } }
export const tick = async () => { for (const f of timers) f(mkcx()); await settle(); };
export const realExec = async (command, args) => {
  try { return { code: 0, stdout: execFileSync(command, args, { encoding: "utf8" }), stderr: "" }; }
  catch (e) { return { code: e.status ?? 1, stdout: "", stderr: String(e) }; }
};
export const ideasFile = () => JSON.parse(readFileSync(join(data, "ideas.json"), "utf8")).ideas;
export const resetTimers = () => { timers = []; };

export function registerFileHooks() {
  after(() => rmSync(dir, { recursive: true }));
  afterEach(async () => {
    assert.equal(await stillRunning(), 0, "spawned work still running would race the next test's reset of the data folder");
  });
  beforeEach(() => {
    rmSync(join(dir, "data"), { recursive: true, force: true });
    mkdirSync(inbox, { recursive: true });
    writeFileSync(join(data, "config.json"), JSON.stringify(CONFIG_JSON));
    writeFileSync(join(data, "ideas.json"), JSON.stringify({ version: 1, ideas: IDEAS }));
    spawned = []; timers = []; running = new Set();
    resetHost({ appHome: dir, home: "/h" });
    H.exec = realExec;
  });
}

export async function popup(over = {}) {
  H.props = { role: "ideas", lang: "en", dark: true, overlay: "ovI", projectId: "patrons", session: "s9", ...over };
  const v = new Patchbay();
  v.init({}, mkcx());
  await settle();
  reset(); v.render();
  return v;
}

const SILENT = { value: () => "" };
export function drawn(rows, { m = {}, ui = {}, h } = {}) {
  const query = m.query ?? "";
  const current = ui.current === undefined ? rows[0] ?? null : ui.current;
  const typed = ui.typed ?? "";
  reset();
  ideasView({ lang: "en", now: NOW, rows, total: rows.length, places: placesOf(rows, rows, { config: CONFIG, now: NOW }), place: "all", by: "all", query,
    target: null, oneProject: false, removed: 0, ...m },
  { input: SILENT, find: { value: () => query }, finding: false, scroll: {}, width: 1132, placesOpen: false, marked: null, editing: false, note: {}, picking: null,
    ...ui, current, typed: () => typed }, tk, (k, p) => t("en", k, p), h ?? new Proxy({}, { get: () => () => {} }));
  return state;
}

export const FRESH = () => ({ boot: NOW, work: { i2: { id: "s1", tab: "t7", state: "working", glyph: null, line: null } } });
const BOUND_IN_LIST = { "cmd-p": "pb_ideas_project", "cmd-backspace": "pb_ideas_remove" };
const contextNow = () => state.calls.findLast(([m]) => m === "key_context")?.[1];
export function key(k, keystroke = k, cx = mkcx()) {
  const action = contextNow() === "pb_ideas" && BOUND_IN_LIST[keystroke];
  if (action) state.actions[action]({}, cx);
  else state.keyDown.at(-1)({ key: k, keystroke }, cx);
}
export const rerender = (v) => { reset(); v.render(); };

export function keys() {
  const k = Object.create(Patchbay.prototype);
  Object.assign(k, { role: "keys", config: CONFIG, published: {}, keysStart: NOW, ideasId: null, newId: null, ideasActAt: 0, ideaDoneAt: 0 });
  return k;
}
