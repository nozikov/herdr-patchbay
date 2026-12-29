import "./stubs/hooks.mjs";
import { test, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { state, reset, H, resetHost } from "./stubs/ui.mjs";
import { t } from "../lib/i18n.js";

const { default: Patchbay } = await import("../main.js");

const HOME = realpathSync(mkdtempSync(join(tmpdir(), "pb-newp-")));
after(() => rmSync(HOME, { recursive: true }));
const DATA = join(HOME, "data", "patchbay");
const CONFIG_JSON = { language: "en", defaultAgent: "claude", worlds: [
  { id: "own", name: "Own", hue: 155, projects: [{ id: "tv", name: "TV", type: "code-product", folder: "~/code/TV" },
    { id: "repo", name: "repo", type: "code-product", folder: "~/code/repo" }] },
  { id: "fw", name: "Eastley", hue: 250, projects: [{ id: "web", name: "web", folder: "~/code/fw/web" }] }] };
const PROGRAMS = [{ key: "claude", name: "Claude Code", run: ["claude"], installed: true }];

let spawned = [], timers = [];
const mkcx = () => ({ spawn: (f) => { const p = f(mkcx()); spawned.push(p); return p; }, timer: { every(_ms, f) { timers.push(f); }, after() {} },
  notify() {}, sleep: () => new Promise(() => {}), stop_propagation() {} });
async function settle() { for (let i = 0; i < 50; i++) { await new Promise((r) => setImmediate(r)); if (!spawned.length) continue; const now = spawned; spawned = []; await Promise.all(now); } }
const tick = async () => { for (const f of timers) f(mkcx()); await settle(); };

const inits = new Set();
const hasMainBranch = (at) => at.endsWith("/repo");
const isRepo = (at) => hasMainBranch(at) || inits.has(at);
function git(cmd, args) {
  if (cmd !== "git") return { code: 0, stdout: "", stderr: "" };
  const at = args[1];
  if (args[2] === "init") { inits.add(at); return { code: 0, stdout: "", stderr: "" }; }
  if (!isRepo(at)) return { code: 128, stdout: "", stderr: "fatal: not a git repository" };
  if (args.includes("branch")) return { code: 0, stdout: hasMainBranch(at) ? "main\n" : "", stderr: "" };
  return { code: 1, stdout: "", stderr: "" };
}

const made = [];
function makeDir(args) {
  made.push(args);
  mkdirSync(args.at(-1), { recursive: true });
  return { code: 0, stdout: "", stderr: "" };
}

const folderTest = (path) => ({ code: existsSync(path) ? 0 : 1, stdout: "", stderr: "" });
function machine(cmd, args) {
  if (cmd === "mkdir") return makeDir(args);
  return cmd === "test" ? folderTest(args[1]) : git(cmd, args);
}

beforeEach(() => {
  made.length = 0;
  rmSync(join(HOME, "data"), { recursive: true, force: true });
  rmSync(join(HOME, "code", "new"), { recursive: true, force: true });
  mkdirSync(DATA, { recursive: true });
  for (const f of ["TV", "repo", "fw/web"]) mkdirSync(join(HOME, "code", f), { recursive: true });
  writeFileSync(join(DATA, "config.json"), JSON.stringify(CONFIG_JSON));
  spawned = []; timers = []; inits.clear();
  resetHost({ appHome: HOME, home: HOME, exec: machine, spaces: [] });
});

async function openNew(over = {}) {
  H.props = { role: "new", lang: "en", dark: true, overlay: "ovN", ...over };
  const v = new Patchbay();
  v.init({}, mkcx());
  await settle();
  v.ns.programs = PROGRAMS;
  redraw(v);
  return v;
}
const redraw = (v) => { reset(); v.render(); };
const click = async (v, id) => { assert.ok(state.clicks[id], `${id} is clickable`); state.clicks[id]({}, mkcx()); await settle(); redraw(v); };
const config = () => JSON.parse(readFileSync(join(DATA, "config.json"), "utf8"));

test("a product project without git (TV): the window picks its folder, the worktree tile is off, Create is on", async () => {
  const v = await openNew({ projectId: "tv" });
  v.ns.inputs.name.set_value("Первый прототип");
  redraw(v);
  assert.equal(v.ns.where, "project");
  assert.ok(!state.clicks["pb-new-where-worktree"], "the worktree tile takes no click");
  assert.ok(state.texts.includes(t("en", "new.where.worktree.noGit")));
  await click(v, "pb-new-create");
  assert.equal(H.runs.find(([n]) => n === "space.new")[1].folder, `${HOME}/code/TV`);
});

test("a repo with a branch keeps New worktree", async () => {
  const v = await openNew({ projectId: "repo" });
  assert.equal(v.ns.where, "worktree");
  assert.ok(state.clicks["pb-new-where-worktree"]);
});

async function createModeFromTheListsLastRow(v) {
  await click(v, "pb-new-project");
  await click(v, "pb-new-p-create");
  assert.ok(v.ns.create, "create mode");
}
const type = async (v, key, text) => { v.ns.inputs[key].set_value(text); v.ns.inputs[key].fire("change", mkcx()); await tick(); redraw(v); };

test("New project: the folder follows the name beside the world's projects; Create makes it, git init, the project, the session", async () => {
  const v = await openNew({ projectId: "tv" });
  await createModeFromTheListsLastRow(v);
  assert.equal(v.ns.create.worldId, "own", "the chosen project's world");
  assert.equal(v.ns.focus, "pname");
  v.ns.inputs.name.set_value("Первый прототип");
  await type(v, "pname", "tv remote");
  const folder = join(HOME, "code", "tv-remote");
  assert.equal(v.ns.inputs.folder.value(), "~/code/tv-remote");
  assert.equal(v.ns.create.there, false);
  assert.ok(state.texts.includes(t("en", "new.folder.made")));
  assert.ok(state.texts.includes(t("en", "new.createsProject", { agent: "Claude Code" })));
  assert.ok(!state.texts.includes(t("en", "new.where")), "no Where in create mode");
  await click(v, "pb-new-create");
  assert.ok(existsSync(folder), "the folder is made");
  assert.ok(H.execs.some(([c, a]) => c === "git" && a[1] === folder && a[2] === "init"), "git init in it");
  const own = config().worlds[0];
  assert.deepEqual(own.projects.at(-1), { id: "tv-remote", name: "tv remote", type: "code-work", folder: "~/code/tv-remote" });
  const space = H.runs.find(([n]) => n === "space.new");
  assert.deepEqual([space[1].name, space[1].folder, space[1].tab], ["tv-remote", folder, "Первый прототип"]);
  assert.equal(H.shared["patchbay.pending"].at(-1).projectId, "tv-remote");
  assert.deepEqual(H.closed, ["ovN"]);
});

test("New project in a new world: «New world» turns the field into its name; both are written", async () => {
  const v = await openNew({ projectId: "web" });
  await createModeFromTheListsLastRow(v);
  assert.equal(v.ns.create.worldId, "fw");
  await type(v, "pname", "Пульт");
  assert.equal(v.ns.inputs.folder.value(), "~/code/fw/пульт", "beside Eastley's projects");
  await click(v, "pb-new-world");
  await click(v, "pb-new-w-create");
  assert.ok(state.ids.includes("pb-new-wname"));
  assert.equal(v.ns.inputs.folder.value(), "~/code/пульт", "a new world: beside every project");
  assert.ok(!state.clicks["pb-new-create"], "no world name yet");
  assert.ok(state.texts.includes(t("en", "new.error.world-name")));
  await type(v, "wname", "Дом");
  await click(v, "pb-new-create");
  const w = config().worlds.at(-1);
  assert.deepEqual([w.id, w.name, w.projects.map((p) => p.id)], ["дом", "Дом", ["пульт"]]);
});

test("New project from a folder that is there: nothing is made, no git init; its git decides the type", async () => {
  const v = await openNew({ projectId: "tv" });
  await createModeFromTheListsLastRow(v);
  await type(v, "pname", "other");
  mkdirSync(join(HOME, "code", "mine"), { recursive: true });
  await type(v, "folder", "~/code/mine");
  await type(v, "pname", "renamed");
  assert.equal(v.ns.inputs.folder.value(), "~/code/mine", "a folder typed in stays");
  assert.equal(v.ns.create.there, true);
  assert.ok(state.texts.includes(t("en", "new.addsProject", { agent: "Claude Code" })));
  await click(v, "pb-new-create");
  assert.ok(!H.execs.some(([c, a]) => c === "git" && a[2] === "init"));
  assert.deepEqual(config().worlds[0].projects.at(-1), { id: "renamed", name: "renamed", type: "no-git", folder: "~/code/mine" });
});

test("New project: a folder another project has keeps Create off and says so; picking a project leaves create mode", async () => {
  const v = await openNew({ projectId: "tv" });
  await createModeFromTheListsLastRow(v);
  await type(v, "pname", "dup");
  await type(v, "folder", "~/code/repo");
  assert.ok(state.texts.includes(t("en", "new.error.folder-taken")));
  assert.ok(!state.clicks["pb-new-create"]);
  await click(v, "pb-new-project");
  state.itemClicks["pb-new-plist"]("repo", mkcx()); await settle(); redraw(v);
  assert.equal(v.ns.create, null);
  assert.ok(state.texts.includes(t("en", "new.where")));
});

test("Change… puts the picked folder in, under ~", async () => {
  const v = await openNew({ projectId: "tv" });
  await createModeFromTheListsLastRow(v);
  H.picked = join(HOME, "code", "fw");
  await click(v, "pb-new-folder-change");
  assert.equal(v.ns.inputs.folder.value(), "~/code/fw");
  await type(v, "pname", "x");
  assert.equal(v.ns.inputs.folder.value(), "~/code/fw", "chosen: the name no longer moves it");
});

test("a world's «New project here» opens on a new project in that world; no project at all opens on a new world", async () => {
  const v = await openNew({ create: { worldId: "fw" } });
  assert.equal(v.ns.create?.worldId, "fw");
  writeFileSync(join(DATA, "config.json"), JSON.stringify({ language: "en", worlds: [] }));
  const e = await openNew({});
  assert.equal(e.ns.create?.worldNew, true);
  assert.ok(state.ids.includes("pb-new-wname"));
});

test("Tab in create mode: the session's name, the project's name, the folder (and the new world's name when there is one)", async () => {
  const v = await openNew({ projectId: "tv" });
  await createModeFromTheListsLastRow(v);
  const seen = [];
  for (const k of Object.keys(v.ns.inputs)) v.ns.inputs[k].focus = () => { v.ns.focus = k; seen.push(k); };
  const press = (keystroke) => v.newKeys({ keystroke }, mkcx());
  v.ns.focus = "name";
  press("tab"); press("tab"); press("tab");
  assert.deepEqual(seen, ["pname", "folder", "name"]);
  v.ns.create.worldNew = true;
  press("shift-tab");
  assert.deepEqual(seen.at(-1), "folder");
  press("shift-tab");
  assert.deepEqual(seen.at(-1), "wname");
});

test("New project: a relative folder, or an agent that is not there, keeps Create off and touches nothing", async () => {
  const v = await openNew({ projectId: "tv" });
  await createModeFromTheListsLastRow(v);
  await type(v, "pname", "rel");
  await type(v, "folder", "tv-remote");
  assert.ok(state.texts.includes(t("en", "new.error.folder")));
  assert.ok(!state.clicks["pb-new-create"]);
  v.createNew(mkcx()); await settle();
  await type(v, "folder", "~/code/fine");
  v.ns.programs = [];
  redraw(v);
  assert.ok(state.texts.includes(t("en", "new.error.no-agents")));
  v.createNew(mkcx()); await settle();
  assert.ok(!existsSync(join(HOME, "code", "fine")) && !existsSync(join(HOME, "tv-remote")), "no folder made");
  assert.equal(config().worlds[0].projects.length, 2, "config.json untouched");
});

test("New project: a folder that cannot be made says the project was not made, with the reason; nothing is written", async () => {
  const v = await openNew({ projectId: "tv" });
  await createModeFromTheListsLastRow(v);
  writeFileSync(join(HOME, "code", "afile"), "x");
  await type(v, "pname", "x");
  await type(v, "folder", "~/code/afile/sub");
  await click(v, "pb-new-create");
  assert.equal(v.ns.busy, false);
  assert.ok(state.texts.some((s) => s.startsWith(t("en", "new.error.create"))), "the create error, not git's worktree one");
  assert.ok(!state.texts.some((s) => s.startsWith(t("en", "new.error.git"))));
  assert.equal(config().worlds[0].projects.length, 2);
});

test("the project list: a virtual list whose rows hold no handler (Herdr refuses one in its item renderer), so a click comes by the row's key and a world head's picks nothing; its search takes the keys, typing narrows it, Enter picks the first; nothing found: a new project so named", async () => {
  const v = await openNew({ projectId: "tv" });
  await click(v, "pb-new-project");
  assert.equal(v.ns.focus, "find");
  assert.ok(state.itemClicks["pb-new-plist"], "a virtual list (as ⌘K's): it scrolls by itself in a popup");
  assert.ok(state.calls.some(([k]) => k === "track_scroll"));
  state.itemClicks["pb-new-plist"]("w:own", mkcx()); await settle();
  assert.equal(v.ns.projectId, "tv", "a world head picks nothing");
  await type(v, "find", "rep");
  assert.ok(state.texts.includes("repo") && !state.texts.includes("TV"), "only what matches");
  v.ns.inputs.find.fire("submit", mkcx()); await settle(); redraw(v);
  assert.equal(v.ns.projectId, "repo");
  assert.equal(v.ns.list, null);
  await click(v, "pb-new-project");
  assert.equal(v.ns.inputs.find.value(), "", "opened again: the search is empty");
  await type(v, "find", "pult");
  assert.ok(state.texts.includes(t("en", "new.project.nothing")));
  assert.ok(state.texts.includes(t("en", "new.project.newNamed", { name: "pult" })));
  v.ns.inputs.find.fire("submit", mkcx()); await settle(); redraw(v);
  assert.ok(v.ns.create);
  assert.equal(v.ns.inputs.pname.value(), "pult");
  assert.equal(v.ns.inputs.folder.value(), "~/code/pult");
});

test("New project opens in the asked world, else the chosen project's world, else the first", async () => {
  const v = await openNew({ projectId: "web" });
  v.startCreate("own");
  assert.equal(v.ns.create.worldId, "own");
  v.startCreate(null);
  assert.equal(v.ns.create.worldId, "fw");
  v.startCreate("nope");
  assert.equal(v.ns.create.worldId, "fw");
  v.ns.projectId = null;
  v.startCreate(null);
  assert.equal(v.ns.create.worldId, "own");
});

test("whether the new project's folder is there is asked once per path the field shows, on the window's tick", async () => {
  const v = await openNew({ projectId: "tv" });
  v.startCreate(null);
  await type(v, "pname", "Zeta");
  const asks = () => H.execs.filter(([c, a]) => c === "test" && a[1] === join(HOME, "code", "zeta")).length;
  await tick();
  await tick();
  assert.equal(asks(), 1);
  assert.equal(v.ns.create.there, false);
  await type(v, "pname", "Zeta2");
  await tick();
  await type(v, "pname", "Zeta");
  await tick();
  assert.equal(asks(), 2);
});

test("a new project's folder is made by a command: the host lets a mod write its own files only under the app's folder", async () => {
  const { makeFolder } = await import("../io/git.js");
  const path = join(HOME, "code", "new", "a folder");
  assert.deepEqual(await makeFolder(path), { ok: true });
  assert.deepEqual(made, [["-p", "--", path]]);
});
