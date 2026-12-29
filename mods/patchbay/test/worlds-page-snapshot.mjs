import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { state, reset } from "./stubs/ui.mjs";
import { plain } from "./calls-kit.mjs";
import { tokens } from "../lib/tokens.js";
import { t } from "../lib/i18n.js";
import { parseConfig } from "../lib/config.js";

const { worlds } = await import("../ui/settings-worlds.js");
const HOME = "/Users/me";
const PATRONS = { id: "patrons", name: "patrons", type: "code-work", folder: "~/IdeaProjects/patrons", repos: ["~/IdeaProjects/patrons-SVC", "~/x/other"],
  worktreeRoots: ["~/wt"], baseBranch: "develop", grouping: "always" };
const RAW = `${JSON.stringify({ worlds: [{ id: "sh", name: "Ashdown", hue: 305, projects: [PATRONS, { id: "site", name: "site", type: "no-git", folder: "~/site" }] },
  { id: "own", name: "Own", hue: 335, projects: [] }] }, null, 2)}\n`;
const NONE = '{\n  "worlds": []\n}\n';
const FOLDERS = ["~/IdeaProjects/patrons", "~/site", "/Users/me/picked"];
const E = { worldName: "settings.worlds.err.name", projectName: "settings.worlds.err.name", folder: "settings.worlds.err.folder", baseBranch: "settings.worlds.err.branch",
  deleteWorld: "settings.worlds.err.noFolder", removeProject: "settings.worlds.err.noFolder", newWorld: "settings.worlds.err.name", newName: "settings.worlds.err.name",
  newId: "settings.worlds.err.idTaken", newFolder: "settings.worlds.err.folder" };
const OPEN = { open: "patrons" };
const SCENES = {
  none: { raw: NONE }, plain: {}, "plain-ru": { lang: "ru", drawnOnly: true }, "own-world": { state: { world: "own" }, drawnOnly: true }, "own-confirm": { state: { world: "own", confirm: true }, err: ["deleteWorld"] },
  "world-errors": { err: ["worldName", "deleteWorld"], state: { confirm: true } },
  open: { state: OPEN }, "open-ru": { lang: "ru", state: OPEN, drawnOnly: true }, "open-missing": { state: OPEN, folders: { "~/IdeaProjects/patrons": false } },
  "open-site": { state: { open: "site" }, drawnOnly: true }, "open-list": { state: { ...OPEN, list: "type" } },
  "open-removing": { state: { ...OPEN, removing: "patrons" }, err: ["removeProject"] },
  "open-errors": { state: OPEN, err: ["projectName", "folder", "baseBranch"], values: { projectName: "", folder: "~/gone", baseBranch: "bad ref" } },
  "open-typed": { state: OPEN, values: { folder: "~/site", projectName: "shop2", baseBranch: "" } },
  "add-world": { state: { adding: "world" }, err: ["newWorld"], values: { newWorld: "Open source" } },
  "add-world-ok": { state: { adding: "world" }, values: { newWorld: "Open source" } },
  "add-project": { state: { adding: "project", newFolder: "~/site", newType: "no-git" }, values: { newName: "Site two", newId: "site" } },
  "add-project-errors": { state: { adding: "project", newFolder: "~/gone" }, err: ["newName", "newId", "newFolder"], values: { newName: "", newId: "patrons" } },
  "add-project-ok": { state: { adding: "project", newFolder: "~/site" }, values: { newName: "Brand new", newId: "brand-new" } },
};
const EVENTS = ["submit", "blur", "focus", "change"];

function page(sc) {
  const log = [];
  let tasks = [];
  const cx = { stopped: 0, stop_propagation() { cx.stopped++; }, notify() { log.push(["notify"]); }, spawn(f) { const p = f(cx); tasks.push(p); return p; } };
  const lang = sc.lang ?? "en";
  const raw = sc.raw ?? RAW;
  const ctx = { tk: tokens(true), t: (k, p) => t(lang, k, p), raw, config: parseConfig(raw, HOME), props: {}, state: {}, home: HOME, folders: { ...sc.folders },
    save: (edit) => {
      try { ctx.raw = edit(ctx.raw); log.push(["save", createHash("sha256").update(ctx.raw).digest("hex").slice(0, 10), ctx.raw.length]); return Promise.resolve({ ok: true, changed: true }); } catch (e) { log.push(["save-error", e.message]); return Promise.resolve({ ok: false, error: e.message }); }
    },
    isFolder: async (p) => { log.push(["isFolder", p]); return FOLDERS.includes(p); },
    pickFolder: async (title) => { log.push(["pickFolder", title]); return "/Users/me/picked"; },
    pictures: { fromSite: async (address) => { log.push(["fromSite", address]); return { error: "address" }; }, fromFile: async () => ({ error: "file" }),
      pick: async (title) => { log.push(["pick", title]); return null; }, drop: (name) => log.push(["drop", name]) },
    worktrees: (id) => log.push(["worktrees", id]) };
  worlds.init(ctx);
  Object.assign(ctx.state, sc.state);
  const settle = async () => { while (tasks.length) { const n = tasks; tasks = []; await Promise.all(n); await new Promise((r) => setImmediate(r)); } };
  const draw = () => { reset(); return worlds.render(ctx); };
  const fields = () => Object.fromEntries(Object.entries(ctx.state.inputs).map(([k, v]) => [k, v.value()]));
  const after = () => [JSON.stringify(log), short(JSON.stringify([ctx.state, fields(), ctx.folders], (k, v) => (k === "inputs" || k === "act" ? undefined : v)))];
  return { ctx, cx, log, draw, settle, after, fillAfterFirstDrawing: () => {
    Object.assign(ctx.state, sc.state);
    for (const k of sc.err ?? []) ctx.state.err[k] = E[k];
    for (const [k, v] of Object.entries(sc.values ?? {})) { ctx.state.inputs[k].set_value(v); ctx.state.focus[k] = true; }
  } };
}
const short = (text) => createHash("sha256").update(text).digest("hex").slice(0, 12);
const hash = (calls) => createHash("sha256").update(JSON.stringify(calls.map((c) => c.map(plain)))).digest("hex");

async function scene(sc) {
  const p = page(sc);
  p.draw(); p.fillAfterFirstDrawing(); p.draw();
  const out = { calls: hash(state.calls), count: state.calls.length, ids: state.ids.slice(), texts: state.texts.slice(), svgs: state.svgs.slice(), handlers: [] };
  const clicks = Object.keys(state.clicks);
  const fresh = async (name, run) => {
    const q = page(sc);
    q.draw(); q.fillAfterFirstDrawing(); q.draw(); q.log.length = 0;
    let threw = null;
    try { run(q); await q.settle(); } catch (e) { threw = e.message; }
    const state1 = q.after();
    q.log.length = 0;
    q.draw();
    out.handlers.push([name, ...state1, hash(state.calls), q.cx.stopped, threw]);
  };
  if (sc.drawnOnly) return out;
  for (const id of clicks) await fresh(`click ${id}`, (q) => { state.clicks[id]({}, q.cx); });
  for (const k of Object.keys(p.ctx.state.inputs)) for (const ev of EVENTS) await fresh(`${k} ${ev}`, (q) => q.ctx.state.inputs[k].fire(ev, q.cx));
  return out;
}

export async function snapshot() {
  const out = {};
  for (const [name, sc] of Object.entries(SCENES)) out[name] = await scene(sc);
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.stdout.write(`${JSON.stringify(await snapshot(), null, 1)}\n`);
