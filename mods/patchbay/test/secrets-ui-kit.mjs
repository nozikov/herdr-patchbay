import assert from "node:assert/strict";
import { state, reset } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";
import { t } from "../lib/i18n.js";

const { secrets } = await import("../ui/settings-secrets.js");

export const HOME = "/Users/me";
export const NOW = Date.now();
export const GRANT = { id: "0F8E2A4C-1B3D-4E5F-8A9B-0C1D2E3F4A5B", file: `${HOME}/w/patrons/tools/export.sh`, project: "patrons" };
export const LIST = [
  { name: "GITLAB_TOKEN", projects: [], grants: [], lastGiven: null, unreadable: false },
  { name: "JIRA_TOKEN", projects: ["patrons", "gone"], grants: [GRANT, { ...GRANT, id: "1F8E2A4C-1B3D-4E5F-8A9B-0C1D2E3F4A5B", display: "db-mcp", project: null }],
    lastGiven: NOW - 3 * 60000, unreadable: false },
  { name: "OLD_KEY", projects: ["prints"], grants: [], lastGiven: null, unreadable: true },
];
export const CONFIG = { language: "en", worlds: [
  { id: "sh", name: "Avito", hue: 120, projects: [{ id: "patrons", name: "Patrons" }, { id: "prints", name: "Pickup" }] },
  { id: "os", name: "Open", hue: 200, projects: [{ id: "herdr", name: "Herdr" }] },
] };
export const VARS = [
  { name: "DB_TEST_CONNECTION", value: "jdbc:oracle:thin:@//db-test.example:1521/TESTPDB?connectTimeout=5000", changedAt: NOW - 25 * 3600000 },
  { name: "JIRA_URL", value: "https://jira.example", changedAt: NOW - 3 * 60000 },
];
export const en = (k, p) => t("en", k, p);

export function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

function fakeSecrets(over = {}) {
  const calls = [];
  const rec = (name, result) => async (...args) => { calls.push([name, ...args]); return typeof result === "function" ? result(...args) : result; };
  const api = {
    hasIssuer: rec("hasIssuer", true),
    secretsList: rec("secretsList", { secrets: LIST }),
    secretsJournal: rec("secretsJournal", { lines: [] }),
    secretAdd: rec("secretAdd", { ok: true }),
    secretSet: rec("secretSet", { ok: true }),
    secretShow: rec("secretShow", { value: "s3cr3t-value" }),
    secretRemove: rec("secretRemove", { ok: true }),
    secretProjects: rec("secretProjects", { ok: true }),
    grantRevoke: rec("grantRevoke", { ok: true }),
    sweepValueFiles: rec("sweepValueFiles", undefined),
    varsList: rec("varsList", { vars: VARS, off: false }),
    varAdd: rec("varAdd", { ok: true }),
    varSet: rec("varSet", { ok: true }),
    varRemove: rec("varRemove", { ok: true }),
  };
  for (const [k, v] of Object.entries(over)) api[k] = rec(k, v);
  return { api, calls };
}

function contexts() {
  const pending = [];
  const stale = [];
  const notes = { spawned: 0, handler: 0, clipboard: [], timers: [] };
  const spawnOn = (f) => { const p = f(asyncCx()); pending.push(p); return p; };
  function asyncCx() {
    return { stop_propagation() {}, notify() { notes.spawned++; }, spawn: spawnOn };
  }
  function handlerCx() {
    let live = true;
    queueMicrotask(() => { live = false; });
    const use = (what) => { if (!live) stale.push(what); };
    return {
      stop_propagation() {},
      notify() { use("notify after an await"); notes.handler++; },
      spawn(f) { use("spawn after an await"); return spawnOn(f); },
      write_to_clipboard(text) { use("clipboard after an await"); notes.clipboard.push(text); },
      timer: { after(ms, f) { use("timer after an await"); notes.timers.push({ ms, run: () => f(asyncCx()) }); } },
    };
  }
  return { pending, stale, notes, asyncCx, handlerCx };
}

export async function make(over = {}) {
  const { api, calls } = fakeSecrets(over);
  const cxs = contexts();
  const ctx = { tk: tokens(true), t: en, config: CONFIG, raw: "{}", props: {}, state: {}, home: HOME, secrets: api };
  secrets.init(ctx, cxs.asyncCx());
  const settle = async () => {
    const tick = () => new Promise((r) => setImmediate(r));
    for (let i = 0; i < 20; i++) { await tick(); await Promise.race([Promise.all([...cxs.pending]), tick()]); }
    assert.deepEqual(cxs.stale, [], "a handler's context is used only before its first await");
  };
  await settle();
  const draw = () => { reset(); return secrets.render(ctx); };
  draw();
  const press = (id) => { draw(); assert.ok(state.clicks[id], `${id} takes a click`); state.clicks[id]({}, cxs.handlerCx()); draw(); };
  const click = async (id) => { press(id); await settle(); draw(); };
  const named = (name) => calls.filter((c) => c[0] === name);
  return { ctx, st: ctx.state, get cx() { return cxs.handlerCx(); }, acx: cxs.asyncCx, notes: cxs.notes, calls, named, settle, draw, click, press };
}

export const has = (text) => state.texts.includes(text);
