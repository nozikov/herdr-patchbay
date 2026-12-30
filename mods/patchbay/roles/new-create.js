import { props, setShared, shared, closeOverlay, home, settings } from "herdr";
import { run, spaces, focused, layout } from "./now.js";
import { t } from "../lib/i18n.js";
import { tilde, placeTab, ownNewTab, projectChoices, filterChoices, defaultFrom, defaultWhere, projectFolders, canWorktree } from "../lib/new-session.js";
import { FIRST, FIRST_KEEP } from "../lib/first-message.js";
import { bodyMaxOf, newSessionView } from "../ui/new-session.js";
import { addWorktree, saveConfig } from "../io.js";
import { behind, viewOfNew } from "../lib/view.js";
import { tok, OPENING, PENDING, PENDING_MAX, IDEA_DONE, NEW_WIDTH } from "./shared.js";
import { createModel, createHint } from "./new-project.js";
import { launchView, fitPick, freshPick } from "../lib/launch.js";
import { markOf } from "../lib/world-mark.js";
import { agentToRemember, rememberAgent } from "../lib/agent-pick.js";

export async function makeWorktree(ns, plan) {
  const r = await addWorktree(plan.createWorktree);
  if (r.ok) return true;
  ns.busy = false;
  ns.gitError = r.reason ? t(ns.lang, `new.error.${r.reason}`, { path: tilde(plan.createWorktree.path, home()), branch: plan.createWorktree.branch })
    : r.error || (r.code == null ? "" : t(ns.lang, "new.error.exit", { code: r.code }));
  return false;
}

export function openTab(command, args, view = null) {
  const tabIds = (list, id) => (list.find((s) => s.id === id)?.tabs ?? []).map((x) => x.id);
  const allTabs = () => spaces().flatMap((s) => (s.tabs ?? []).map((x) => ({ ...x, space: s.id })));
  const space = args.space ?? null;
  const known = new Set(allTabs().map((x) => x.id));
  const before = space ? tabIds(spaces(), space) : [...known];
  const tabName = command === "space.new" ? args.tab : args.name;
  const opening = args.focus === false ? null : behind(layout(), view, spaces(), { space, tabName }, Date.now());
  run(command, opening ? { ...args, focus: false } : args);
  if (opening) setShared(OPENING, opening);
  const fresh = allTabs().filter((x) => !known.has(x.id));
  const own = tabName ? ownNewTab(fresh, known, tabName) : fresh.length === 1 && fresh[0];
  const where = own ? { space: own.space, tab: own.id } : { space, before, ...(tabName ? { tabName } : {}) };
  return { where, known };
}

export function pushPending(entry) {
  const list = Array.isArray(shared(PENDING)) ? shared(PENDING) : [];
  setShared(PENDING, [...list.slice(-(PENDING_MAX - 1)), entry]);
}

export function placeSession(ns, plan, { quiet = false } = {}) {
  const args = { folder: plan.cwd, argv: plan.agentArgv, ...(quiet ? { focus: false } : {}) };
  if (focused()?.space) args.space = focused().space;
  if (plan.record.name) args.name = plan.record.name;
  const place = placeTab(spaces(), ns.config, plan.record.projectId, args);
  const { where, known } = openTab(place.command, place.args, viewOfNew(plan.agent, plan.record.view, ns.config?.chat?.defaultView));
  const entry = { at: Date.now(), cwd: plan.cwd, ...plan.record, ...where };
  return { entry, known };
}

export function launchPlan(ns, plan, how) {
  const placed = placeSession(ns, plan, how);
  pushPending(placed.entry);
  return placed;
}

export function queueFirst(plan, entry, known) {
  if (!plan.firstMessage) return;
  const first = { at: entry.at, text: plan.firstMessage, cwd: entry.cwd, space: entry.space,
    ...(entry.startedBy ? { startedBy: entry.startedBy, name: entry.name } : {}),
    ...(entry.tab ? { tab: entry.tab } : { before: entry.space ? entry.before : [...known], ...(entry.tabName ? { tabName: entry.tabName } : {}) }) };
  const waiting = shared(FIRST);
  const list = Array.isArray(waiting) ? waiting : [], cutBefore = list.length - (FIRST_KEEP - 1);
  setShared(FIRST, [...list.filter((other, i) => i >= cutBefore || other.startedBy), first]);
}

export const agentChoices = (programs) => (programs ?? []).filter((p) => p.installed !== false && p.run?.length)
  .map((p) => ({ key: p.key, name: p.name || p.key }));

export function newHint(view, agent) {
  const ns = view.ns, lang = ns.lang;
  const loading = { hint: { text: t(lang, "new.loading"), error: false }, warn: null, canCreate: false };
  if (!ns.config || !ns.programs) return loading;
  if (ns.create) return createHint(view, agent?.name ?? ns.agent);
  const plan = view.nsPlan();
  if (plan.error === "no-git-info") return loading;
  if (plan.error) {
    const text = t(lang, `new.error.${plan.error}`, { agent: agent?.name ?? ns.agent, base: plan.base ?? "" });
    return { hint: { text, error: true }, warn: null, canCreate: false };
  }
  const hint = { text: t(lang, hintKey(ns, plan), { path: tilde(plan.cwd, home()), agent: agent?.name ?? plan.agent }), error: false };
  return { hint, warn: planWarn(view, plan), canCreate: !ns.busy };
}

function hintKey(ns, plan) {
  if (ns.busy) return "new.creating";
  if (plan.createWorktree) return "new.creates";
  return "new.opens";
}

function planWarn(view, plan) {
  if (!plan.warn) return null;
  const lang = view.ns.lang, folder = view.nsRepo();
  return t(lang, `new.warn.${plan.warn}`, { current: (folder && view.ns.git.get(folder)?.current) || t(lang, "new.warn.unknown") });
}

const ADVANCED_LISTS = new Set(["level", "agent", "perm", "model", "effort"]);
const launchContext = (ns) => ({ chat: ns.config?.chat, codex: ns.codex, claude: ns.claude });

export function newHandlers(view, config) {
  const ns = view.ns;
  return {
    close: () => closeOverlay(props().overlay),
    create: (cx) => view.createNew(cx),
    toggleList: (which, cx) => {
      if (which !== "world") ns.list = ns.list === which ? null : which;
      else if (ns.create) ns.create.list = ns.create.list ? null : "world";
      if (ns.list === "project") { ns.inputs.find.set_value(""); ns.focus = "find"; ns.inputs.find.focus(); ns.listScroll.scroll_to_item(0, "top"); }
      else if (ns.focus === "find") { ns.focus = "name"; ns.inputs.name.focus(); }
      cx.notify();
    },
    pickProject: (id, cx) => {
      ns.projectId = id; ns.list = null; ns.gitError = null; ns.create = null;
      const pf = ns.prefill;
      if (pf?.repo && !projectFolders(config, id).includes(pf.repo)) ns.prefill = { ...pf, repo: null };
      if (!pf || !(pf.existing || pf.branch == null || pf.resume)) view.nsSetWhere(defaultWhere(config, id));
      if (ns.focus === "project" || ns.focus === "find") { ns.focus = "name"; ns.inputs.name.focus(); }
      view.loadGit(cx);
      cx.notify();
    },
    pickLevel: (level, cx) => { ns.level = { level, task: null, picked: true }; ns.list = null; cx.notify(); },
    pickAgent: (key, cx) => { ns.agent = key; ns.agentPicked = true; ns.list = null; ns.launch = freshPick(config.access); cx.notify(); },
    pickPerm: (perm, cx) => { ns.launch = { ...ns.launch, perm }; ns.list = null; cx.notify(); },
    pickModel: (model, cx) => { ns.launch = fitPick(ns.agent, { ...ns.launch, model }, launchContext(ns)); ns.list = null; cx.notify(); },
    pickEffort: (effort, cx) => { ns.launch = { ...ns.launch, effort }; ns.list = null; cx.notify(); },
    where: (value, cx) => {
      if (value === "worktree" && !canWorktree(view.nsGit())) return;
      view.nsSetWhere(value); ns.gitError = null; cx.notify();
    },
    advanced: (cx) => { ns.advanced = !ns.advanced; if (!ns.advanced && ADVANCED_LISTS.has(ns.list)) ns.list = null; cx.notify(); },
    keys: (e, cx) => view.newKeys(e, cx),
    ...view.createHandlers(),
  };
}

function fromDefaultOf(view, config) {
  const ns = view.ns;
  if (!config || ns.where !== "worktree") return null;
  return defaultFrom(config, ns.projectId, view.nsRepo() ? ns.git.get(view.nsRepo()) : null);
}

const shownLevel = (ns) => (ns.prefill?.resume ? null : ns.level);

function errorBlock(ns) {
  if (ns.createError != null) return [t(ns.lang, "new.error.create"), ns.createError].filter(Boolean).join("\n");
  return ns.gitError ? `${t(ns.lang, "new.error.git")}\n${ns.gitError}` : null;
}

function tabOrder(ns) {
  const create = ns.create ? ["pname", ...(ns.create.worldNew ? ["wname"] : []), "folder"] : [];
  const advanced = ns.prefill?.resume ? ["task", "branch", "from"] : ["task", "branch", "from", "first"];
  return ["name", ...create, ...(ns.advanced ? advanced : [])];
}

export const newCreateMethods = {
  pickFound(cx) {
    const ns = this.ns;
    if (!ns.config) return;
    const first = filterChoices(projectChoices(ns.config), ns.inputs.find.value())[0]?.projects[0];
    if (first) newHandlers(this, ns.config).pickProject(first.id, cx);
    else this.createHandlers().createProject(cx);
  },

  createNew(cx) {
    const ns = this.ns;
    if (ns.busy || !ns.config || !ns.programs) return;
    if (ns.create ? !createHint(this, ns.agent).canCreate : this.nsPlan().error) return;
    ns.busy = true;
    ns.gitError = null;
    ns.createError = null;
    cx.notify();
    cx.spawn(async (cx) => {
      if (!(await this.startNew())) { ns.busy = false; cx.notify(); }
    });
  },

  async startNew() {
    const ns = this.ns;
    if (ns.create && !(await this.createProject())) return false;
    const plan = this.nsPlan();
    if (plan.error) return false;
    if (plan.createWorktree && !(await makeWorktree(ns, plan))) return false;
    const { entry, known } = launchPlan(ns, plan);
    queueFirst(plan, entry, known);
    const keep = agentToRemember(ns.config, ns.programs, plan.agent);
    if (keep) await saveConfig(rememberAgent(keep));
    if (ns.prefill?.dropIdea) setShared(IDEA_DONE, { id: ns.prefill.dropIdea, at: Date.now() });
    closeOverlay(props().overlay);
    return true;
  },

  newKeys(e, cx) {
    const ns = this.ns;
    if (e.keystroke === "escape" && ns.list) { ns.list = null; cx.notify(); }
    else if (e.keystroke === "escape") closeOverlay(props().overlay);
    else if (e.keystroke === "cmd-enter") this.createNew(cx);
    else if (e.keystroke === "tab" || e.keystroke === "shift-tab") {
      const order = tabOrder(ns);
      const i = order.indexOf(ns.focus);
      const next = i < 0 ? order[0] : order[(i + (e.keystroke === "tab" ? 1 : order.length - 1)) % order.length];
      ns.inputs[next].focus();
    } else return;
    cx.stop_propagation();
  },

  renderNew() {
    const ns = this.ns;
    const tk = tok(ns.dark, ns.density);
    const lang = ns.lang;
    const config = ns.config;
    const choices = config ? projectChoices(config) : [];
    const w = choices.find((x) => x.projects.some((p) => p.id === ns.projectId));
    const pr = w?.projects.find((p) => p.id === ns.projectId);
    const choicesOfAgents = agentChoices(ns.programs);
    const agent = choicesOfAgents.find((a) => a.key === ns.agent) ?? (ns.agent ? { key: ns.agent, name: ns.agent } : null);
    const { hint, warn, canCreate } = newHint(this, agent);
    return newSessionView({
      width: NEW_WIDTH, bodyMax: bodyMaxOf(globalThis.window?.viewport_size?.()?.height, settings()?.zoom, tk.size.row), listScroll: ns.listScroll, loading: !config, choices: filterChoices(choices, ns.inputs.find.value()), project: pr ? { id: pr.id, name: pr.name, world: w.world, ...markOf(w) } : null,
      where: ns.where, advanced: ns.advanced, resume: Boolean(ns.prefill?.resume), priority: shownLevel(ns), list: ns.list, agents: choicesOfAgents, agent, inputs: ns.inputs, focus: ns.focus,
      noProject: choices.length ? t(lang, "new.project.pick") : t(lang, "new.project.none"),
      hint, warn, gitError: errorBlock(ns), canCreate,
      fromDefault: fromDefaultOf(this, config), launch: config && ns.programs ? launchView(ns.agent, ns.launch, launchContext(ns)) : null, noGit: !canWorktree(this.nsGit()), create: ns.create ? createModel(this) : null,
    }, tk, lang, newHandlers(this, config));
  },
};
