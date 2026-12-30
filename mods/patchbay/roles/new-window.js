import { InputState, VirtualListScrollHandle } from "gpui-base";
import { props, knownAgents, home } from "herdr";
import { terminals } from "./now.js";
import { t } from "../lib/i18n.js";
import { planSession, defaultWhere, agentCwds, repoOf, canWorktree } from "../lib/new-session.js";
import { cleanPrefill, lookupKey, branchFor, collapse } from "../lib/tasks-start.js";
import { loadConfig, gitInfo, lookupTask, codexDefaults, knownClaudeModels } from "../io.js";
import { USUAL } from "../lib/priority.js";
import { freshPick } from "../lib/launch.js";
import { CMD_TICK } from "./shared.js";
import { CREATE_INPUTS } from "./new-project.js";
import { focusWhenShown } from "./focus.js";
import { defaultAgentFor } from "../lib/agent-pick.js";

const LOOKUP_PAUSE_MS = 400;
const CODEX = "codex";

const ON_CHANGE = new Map([
  ["task", (view, s) => { forgetOtherTask(view.ns, s.value()); view.ns.lookup = lookupKey(s.value()) ? { text: s.value(), at: Date.now() } : null; }],
  ["pname", (view) => view.followName()],
  ["folder", (view) => view.folderChanged()],
]);

export function newInputs(view, lang) {
  const inputs = {};
  for (const key of ["name", "task", "branch", "from", "first", "find", ...CREATE_INPUTS]) {
    const s = InputState.new({ placeholder: t(lang, `new.${key}.ph`) });
    s.on("change", (_e, cx) => {
      view.ns.gitError = null;
      view.ns.createError = null;
      ON_CHANGE.get(key)?.(view, s);
      cx.notify();
    });
    s.on("submit", (_e, cx) => (key === "find" ? view.pickFound(cx) : view.createNew(cx)));
    s.on("focus", (_e, cx) => { view.ns.focus = key; cx.notify(); });
    inputs[key] = s;
  }
  return inputs;
}

function placeLoaded(view, config, pf) {
  const ns = view.ns;
  const all = config.worlds.flatMap((w) => w.projects);
  if (pf) view.applyPrefill(pf);
  else if (!all.some((x) => x.id === ns.projectId)) ns.projectId = all[0]?.id ?? null;
  ns.config = config;
  ns.launch = freshPick(config.access);
  ns.agent = pf?.resume?.agent ?? pf?.agent ?? config.defaultAgent;
  if (pf) return;
  ns.where = defaultWhere(config, ns.projectId);
  if (view.createAsked || !all.length) view.startCreate(view.createAsked?.worldId ?? null);
}

export function loadNewConfig(view, raw) {
  return async (cx) => {
    const ns = view.ns;
    let config;
    try { config = await loadConfig(); } catch { if (raw) { ns.focus = "name"; focusWhenShown(cx, () => ns.inputs[ns.focus]); } return; }
    const pf = raw ? cleanPrefill(raw, config) : null;
    placeLoaded(view, config, pf);
    focusWhenShown(cx, () => ns.inputs[ns.focus]);
    cx.notify();
    view.loadGit(cx);
    try { ns.programs = await knownAgents(); } catch (e) {
      console.log(`patchbay: new: knownAgents failed: ${e?.message ?? e}`);
      ns.programs = [];
    }
    if (!(pf?.resume?.agent ?? pf?.agent) && !ns.agentPicked) ns.agent = defaultAgentFor(config, ns.programs);
    cx.notify();
    ns.claude = await knownClaudeModels();
    cx.notify();
    if (ns.programs.some((p) => p.key === CODEX && p.installed !== false)) ns.codex = await codexDefaults();
    cx.notify();
  };
}

const chosenLevel = ({ prefill, level: { level } }) => (prefill?.resume || level === USUAL ? {} : { priority: level });

function forgetOtherTask(ns, text) {
  const { task } = ns.level;
  if (task && text.trim().toUpperCase() !== task.toUpperCase()) ns.level = { level: USUAL, task: null };
}

function levelFromTask(ns, level, task) {
  if (level && !ns.level.picked) ns.level = { level, task };
}

export const newWindowMethods = {
  initNew(cx) {
    const p = props() ?? {};
    const lang = p.lang ?? "en";
    const raw = p.prefill && typeof p.prefill === "object" ? p.prefill : null;
    this.ns = {
      lang, dark: p.dark !== false, density: p.density, config: null, programs: null, git: new Map(), projectId: p.projectId ?? null,
      where: "project", agent: null, advanced: Boolean(raw), list: null, busy: false, gitError: null, focus: raw ? null : "name",
      inputs: {}, prefill: null, launch: freshPick(), codex: null, claude: null, lookup: null, lookupSeq: 0, create: null, createError: null, listScroll: VirtualListScrollHandle.new(), level: { level: USUAL, task: null },
    };
    this.createAsked = p.create && typeof p.create === "object" ? p.create : null;
    this.ns.inputs = newInputs(this, lang);
    focusWhenShown(cx, () => this.ns.inputs[this.ns.focus]);
    cx.timer.every(CMD_TICK, (cx) => { this.lookupTick(cx); this.folderTick(cx); });
    cx.spawn(loadNewConfig(this, raw));
  },

  applyPrefill(pf) {
    const ns = this.ns;
    ns.prefill = pf;
    ns.projectId = pf.projectId;
    ns.where = pf.where;
    ns.focus = pf.projectId ? "name" : "project";
    ns.inputs.name.set_value(pf.name);
    ns.inputs.task.set_value(pf.task);
    levelFromTask(ns, pf.priority, pf.task);
    ns.inputs.branch.set_value(pf.branch ?? "");
    ns.inputs.first.set_value(collapse(pf.message));
    ns.lookup = null;
  },

  nsSetWhere(where) {
    this.ns.where = where;
  },

  nsProject() {
    return this.ns.config?.worlds.flatMap((w) => w.projects).find((p) => p.id === this.ns.projectId) ?? null;
  },

  nsRepo() {
    return this.nsProject() ? repoOf(this.ns.config, this.ns.projectId, this.ns.prefill?.repo) : null;
  },

  lookupTick(cx) {
    const ns = this.ns;
    const l = ns.lookup;
    if (!l || !ns.config || Date.now() - l.at < LOOKUP_PAUSE_MS) return;
    ns.lookup = null;
    const text = ns.inputs.task.value();
    const look = lookupKey(text);
    if (text !== l.text || !look || ns.inputs.name.value().trim()) return;
    if (look.kind === "github" && !ns.projectId) return;
    const seq = ++ns.lookupSeq, projectId = ns.projectId;
    cx.spawn(async (cx) => {
      let hit = null;
      try { hit = await lookupTask(look, { config: ns.config, projectId, sleep: (ms) => cx.sleep(ms) }); } catch {}
      if (!hit || seq !== ns.lookupSeq || ns.inputs.task.value() !== text || ns.projectId !== projectId) return;
      const title = hit.title.slice(0, 200);
      levelFromTask(ns, hit.priority, look.key);
      if (!ns.inputs.name.value().trim()) ns.inputs.name.set_value(title);
      if (!ns.inputs.branch.value().trim()) ns.inputs.branch.set_value(branchFor(look.kind === "jira" ? look.key : `#${look.n}`, title));
      cx.notify();
    });
  },

  loadGit(cx) {
    const folder = this.nsRepo();
    if (!folder || this.ns.git.has(folder)) { this.nsFitWhere(); return; }
    this.ns.git.set(folder, null);
    cx.spawn(async (cx) => {
      const info = await gitInfo(folder);
      this.ns.git.set(folder, info ? { ...info, repo: true } : { repo: false, branches: [], current: null });
      this.nsFitWhere();
      cx.notify();
    });
  },

  nsGit() {
    const folder = this.nsRepo();
    return folder ? this.ns.git.get(folder) ?? null : null;
  },

  nsFitWhere() {
    if (this.ns.where === "worktree" && !this.ns.prefill?.existing && !canWorktree(this.nsGit())) this.nsSetWhere("project");
  },

  nsInput() {
    const v = (k) => this.ns.inputs[k].value();
    const pf = this.ns.prefill;
    const first = pf?.message && v("first") === collapse(pf.message) ? pf.message : v("first");
    return { name: v("name"), projectId: this.ns.projectId, where: this.ns.where, task: v("task"), branch: v("branch"),
      from: v("from"), agent: this.ns.agent, firstMessage: first, repo: pf?.repo ?? null,
      existing: Boolean(pf?.existing && (pf.review || v("branch").trim() === pf.branch)), review: pf?.review ?? null, idea: pf?.idea ?? null,
      resume: pf?.resume ?? null, launch: this.ns.launch, ...chosenLevel(this.ns) };
  },

  nsPlan() {
    const folder = this.nsRepo();
    const git = folder ? this.ns.git.get(folder) : null;
    const current = git?.current ?? null;
    return planSession(this.nsInput(), this.ns.config, {
      home: home(), branches: git ? git.branches : null, current,
      remotes: git?.remotes ?? [], originHead: git?.originHead ?? null,
      sessions: agentCwds(terminals(), new Set((this.ns.programs ?? []).map(p => p.key))).map((cwd) => ({ cwd, branch: current })),
      programs: this.ns.programs ?? [],
    });
  },
};
