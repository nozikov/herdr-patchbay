import { InputState } from "../dom-stub.mjs";
import { imp, both, tr, text, LANG, HOME, handlers, tokens, menuScene, moveMenuView, moveRows, rowsHeight, MENU, onApp, onAppWidth } from "./kit.mjs";
import { CFG } from "./fixtures.mjs";

const TX = text("popups");
const { NEW_WIDTH } = await imp("roles/shared.js");
const NEW_POPUP = { width: NEW_WIDTH };

const { newSessionView } = await imp("ui/new-session.js");
const { planSession, projectChoices, defaultWhere, defaultFrom, tilde } = await imp("lib/new-session.js");
const { launchView } = await imp("lib/launch.js");
const CLAUDE_CTX = { chat: { defaultModel: "opus", defaultEffort: "high" }, codex: null };
const CODEX_PICKED = "gpt-6.1-sol", CODEX_LOW = "low";
const CODEX_CTX = { chat: {}, codex: { model: CODEX_PICKED, effort: CODEX_LOW,
  models: [["gpt-6.2-sol", "GPT-6.2-Sol"], ["gpt-6.2-astra", "GPT-6.2-Astra"], ["gpt-6.1-terra", "GPT-6.1 Terra"], [CODEX_PICKED, "GPT-6.1-Sol"]]
    .map(([id, name]) => ({ id, name, efforts: [CODEX_LOW, "medium", "high", "xhigh", "max", "ultra"], defaultEffort: CODEX_LOW })) } };
const pick = (o = {}) => ({ perm: "full", model: null, effort: null, ...o });
const PROGRAMS = [{ key: "claude", name: "Claude Code", run: ["claude"], installed: true },
  { key: "codex", name: "Codex", run: ["codex"], installed: true }, { key: "opencode", name: "opencode", run: ["opencode"], installed: false }];
const GIT_LOCAL_BRANCHES_STALE = { branches: ["main", "develop", "feature/AB-2028-limits"], remotes: ["master", "develop"], originHead: "master" };
const WORKTREE = "worktree", CURRENT = "develop";
function newInputs(typed = {}) {
  const inputs = {};
  for (const key of ["name", "task", "branch", "from", "first", "find"]) {
    inputs[key] = InputState.new({ placeholder: tr(`new.${key}.ph`) });
    inputs[key].set_value(typed[key] ?? "");
  }
  return inputs;
}
function newPlan(o, inputs, { projectId, where, agent }) {
  const v = (k) => inputs[k].value();
  return planSession({ name: v("name"), projectId, where, task: v("task"), branch: v("branch"), from: v("from"), agent: agent.key,
    firstMessage: v("first"), repo: o.repo ?? null, existing: o.existing === true, review: o.review ?? null }, CFG, { ...GIT_LOCAL_BRANCHES_STALE, home: HOME,
    current: CURRENT, sessions: o.sessions ?? [], programs: PROGRAMS });
}
function newHint(plan, agent) {
  if (plan.error) {
    return { hint: { text: tr(`new.error.${plan.error}`, { agent: agent.name, base: plan.base ?? "" }), error: true }, warn: null, canCreate: false };
  }
  const hint = { text: tr(plan.createWorktree ? "new.creates" : "new.opens", { path: tilde(plan.cwd, HOME), agent: agent.name }), error: false };
  return { hint, warn: plan.warn ? tr(`new.warn.${plan.warn}`, { current: CURRENT }) : null, canCreate: true };
}
export function newModel(o = {}) {
  const projectId = "projectId" in o ? o.projectId : "patrons";
  const inputs = newInputs(o.inputs);
  const where = o.where ?? defaultWhere(CFG, projectId);
  const choices = projectChoices(CFG);
  const w = choices.find((x) => x.projects.some((p) => p.id === projectId));
  const pr = w?.projects.find((p) => p.id === projectId);
  const agents = PROGRAMS.filter((p) => p.installed).map((p) => ({ key: p.key, name: p.name }));
  const agent = agents.find((a) => a.key === (o.agent ?? CFG.defaultAgent));
  const { hint, warn, canCreate } = newHint(newPlan(o, inputs, { projectId, where, agent }), agent);
  return { loading: false, choices, project: pr ? { id: pr.id, name: pr.name, world: w.world, hue: w.hue } : null, where,
    width: NEW_WIDTH, advanced: o.advanced ?? false, list: o.list ?? null, agents, agent, inputs, focus: o.focus ?? "name", hint, warn,
    noProject: tr("new.project.pick"), launch: launchView(agent.key, pick(), agent.key === "codex" ? CODEX_CTX : CLAUDE_CTX),
    gitError: o.gitError ?? null, ...(o.priority ? { priority: o.priority } : {}), canCreate, fromDefault: where === WORKTREE ? defaultFrom(CFG, projectId, GIT_LOCAL_BRANCHES_STALE) : null };
}
const newSession = (tk, o) => newSessionView(newModel(o), tk, LANG, handlers());
const newScene = (name, o) => both(name, NEW_POPUP, (tk) => ({ build: () => newSession(tk, o) }));
newScene("new-default", {});
newScene("new-typed", { inputs: { name: TX.new.limits } });
newScene("new-project-list", { list: "project", focus: "find" });
const { filterChoices } = await imp("lib/new-session.js");
const MANY_PROJECTS = [["Ashdown", 305, ["patrons"]], ["Eastley", 250, ["eastley", "eastley-app", "eastley-backend", "eastley-management",
  "eastley-notes", "eastley-notes-search", "eastley-studio", "eastley-web", "eastley-web-73", "eastley-wiki"]],
["Herdr", 210, ["herdr-issues", "herdr-usage-limits", "herdr-patchbay"]],
["Own", 155, ["recipes", "trip-planner", "habit-log", "blog", "dotfiles", "weather-bot", "photo-sorter", "budget", "reading-list", "home-lab", "notes"]]]
  .map(([world, hue, ps]) => ({ worldId: world, world, hue, projects: ps.map((id) => ({ id, name: id })) }));
const longView = (tk, query) => {
  const m = newModel({ list: "project", focus: "find" });
  m.inputs.find.set_value(query);
  return newSessionView({ ...m, choices: filterChoices(MANY_PROJECTS, query) }, tk, LANG, handlers());
};
const longScene = (name, query) => both(name, NEW_POPUP, (tk) => ({ build: () => longView(tk, query) }));
const NEW_ON_APP = { width: onAppWidth(NEW_WIDTH) };
const LONG_HANG = 125, CREATE_HANG = 24, MODELS_HANG = 62;
both("new-project-list_long", { ...NEW_ON_APP, estimate: 530 }, (tk) => ({ build: () => onApp(tk, longView(tk, ""), LONG_HANG) }));
longScene("new-project-list_found", "tv");
longScene("new-project-list_none", "pult");
newScene("new-worktree", { where: WORKTREE, advanced: true, focus: "branch",
  inputs: { name: TX.new.limits, task: "AB-2040", branch: "feature/AB-2040-limits" } });
newScene("new-worktree_branch-exists", { where: WORKTREE, advanced: true, focus: "branch",
  inputs: { name: TX.new.limitsShort, branch: "feature/AB-2028-limits" } });
both("new-worktree_git-error", NEW_POPUP, (tk) => ({ build: () => newSession(tk, { where: WORKTREE,
  inputs: { name: TX.new.limits }, gitError: `${tr("new.error.git")}\nfatal: '${HOME}/.herdr/worktrees/patrons-OPC/limity' already exists` }) }));
newScene("new-project_branch-warning", { where: "project", advanced: true,
  inputs: { name: TX.new.hotfix, branch: "hotfix/AB-2048" },
  sessions: [{ cwd: `${HOME}/IdeaProjects/Ashdown/patrons-OPC`, branch: CURRENT }] });
const { prefillFor, collapse } = await imp("lib/tasks-start.js");
const SVC_FOLDER = `${HOME}/IdeaProjects/Ashdown/patrons-SVC`;
const fromCard = (card, action, last = null) => {
  const pf = prefillFor({ kind: "issue", worldId: "sh", projectId: null, repoFolder: null, branch: null, ...card }, action,
    { config: CFG, lang: LANG, lastProjectOfWorld: () => last });
  return { projectId: pf.projectId, where: pf.where, advanced: true, focus: pf.projectId ? "name" : "project", repo: pf.repo,
    existing: pf.existing, review: pf.review,
    inputs: { name: pf.name, task: pf.task, branch: pf.branch ?? "", first: collapse(pf.message) } };
};
both("new-prefill-start", NEW_POPUP, (tk) => ({ build: () => newSession(tk, fromCard({ id: "issue:AB-2046", key: "AB-2046", taskKey: "AB-2046",
  title: TX.cards.start, url: "https://jira.example/browse/AB-2046" }, "start")) }));
both("new-prefill-review", NEW_POPUP, (tk) => ({ build: () => newSession(tk, fromCard({ id: "gitlab:catalogue-engine/patrons!1236", kind: "mr",
  key: "!1236 SVC", taskKey: "AB-2038", title: "AB-2038: add due_date_hold support", url: "https://gitlab.example/svc/-/merge_requests/1236",
  projectId: "patrons", repoFolder: SVC_FOLDER, branch: "feature/AB-2038-due-date-hold" }, "review")) }));
both("new-prefill-estimate", NEW_POPUP, (tk) => ({ build: () => newSession(tk, fromCard({ id: "issue:AB-2051", key: "AB-2051", taskKey: "AB-2051",
  title: TX.cards.estimate, url: "https://jira.example/browse/AB-2051" }, "estimate", "patrons")) }));
const { resumeBranch } = await imp("lib/history.js");
const RESUMED = { name: TX.new.resumeName, task: "AB-2040", id: "0b6e4f1a-2c3d-4e5f-8a9b-1c2d3e4f5a6b" };
both("new-session_resume", NEW_POPUP, (tk) => ({ build: () => newSessionView({ ...newModel({ where: WORKTREE, advanced: true,
  inputs: { name: RESUMED.name, task: RESUMED.task, branch: resumeBranch(RESUMED) } }), resume: true }, tk, LANG, handlers()) }));
newScene("new-agent-list", { advanced: true, list: "agent", inputs: { name: TX.new.review } });
both("new-nogit", NEW_POPUP, (tk) => ({ build: () => newSessionView({ ...newModel({ projectId: "herdr-issues", where: "project",
  inputs: { name: TX.new.prototype } }), noGit: true }, tk, LANG, handlers()) }));

const { HUES } = await imp("lib/config.js");
const { projectsRoot, folderFor, newProjectError } = await imp("lib/new-project.js");
function createModel(o) {
  const m = newModel({ inputs: { name: TX.new.prototype } });
  const worldId = o.worldNew ? null : o.worldId ?? "sh";
  const name = o.pname ?? "tv-remote";
  const folder = o.folder ?? folderFor(name, projectsRoot(CFG, HOME, worldId));
  for (const [key, value] of [["pname", name], ["wname", o.wname ?? ""], ["folder", tilde(folder, HOME)]]) {
    m.inputs[key] = InputState.new({ placeholder: tr(`new.${key}.ph`) });
    m.inputs[key].set_value(value);
  }
  const w = CFG.worlds.find((x) => x.id === worldId);
  const error = newProjectError({ name, worldId, worldNew: Boolean(o.worldNew), worldName: o.wname ?? "", folder }, CFG);
  const key = o.there ? "new.addsProject" : "new.createsProject";
  return { ...m, focus: o.focus ?? "pname", list: o.list ?? null, canCreate: !error,
    hint: error ? { text: tr(error), error: true } : { text: tr(key, { agent: "Claude Code" }), error: false },
    create: { worldNew: Boolean(o.worldNew), list: o.worldList ? "world" : null, there: o.there ?? false,
      world: w ? { id: w.id, name: w.name, hue: w.hue } : null, worlds: CFG.worlds.map((x) => ({ id: x.id, name: x.name, hue: x.hue })),
      hue: HUES.find((h) => !CFG.worlds.some((x) => x.hue === h)) } };
}
const createScene = (name, o) => both(name, NEW_POPUP, (tk) => ({ build: () => newSessionView(createModel(o), tk, LANG, handlers()) }));
createScene("new-create", {});
both("new-create_list", { ...NEW_ON_APP, estimate: 530 }, (tk) => ({
  build: () => onApp(tk, newSessionView(createModel({ list: "project", focus: "name" }), tk, LANG, handlers()), CREATE_HANG) }));
createScene("new-create_worlds", { worldList: true, focus: "name" });
createScene("new-create_new-world", { worldNew: true, wname: TX.new.world, focus: "wname" });
createScene("new-create_existing", { folder: `${HOME}/Documents/tv-remote`, there: true, focus: "folder" });
createScene("new-create_folder-taken", { folder: `${HOME}/IdeaProjects/herdr-patchbay`, there: true, focus: "folder" });

for (const [name, items, at] of [["menu-session", ["pin", "markUnread", "park", "-", "rename", "move", "copyId", "-", "finish"], "move"],
  ["menu-session_copy-id", ["pin", "markUnread", "park", "-", "rename", "move", "copyId", "-", "finish"], "copyId"], ["menu-session_no-id", ["pin", "markUnread", "park", "-", "rename", "move", "-", "finish"], "rename"],
  ["menu-session_no-rename", ["move"], "move"],
  ["menu-world", ["newProject", "coordinator", "-", "rename", "-", "settingsWorld"], "newProject"], ["menu-shell", ["closeShell"], "closeShell"], ["menu-project", ["rename", "-", "new", "-", "worktrees", "settingsProject"], "new"]]) {
  menuScene(name, items, at);
}
{
  const rows = moveRows(CFG, "patrons");
  both("menu-move", { width: MENU.width, height: rowsHeight(rows, tokens(false).size.row) }, (tk) => ({
    build: () => moveMenuView(rows, { handle: null, at: 2 }, tk, LANG, handlers()) }));
}

const LX = TX.launch;
const CLAUDE_LAUNCH = launchView("claude", pick(), CLAUDE_CTX);
const CODEX_LAUNCH = launchView("codex", pick({ model: CODEX_PICKED, effort: "high" }), CODEX_CTX);
const LAUNCH_HEIGHTS = { "": 761, _perms: 761, _models: 857, _codex: 761, _haiku: 761, _resume: 630 };
const LAUNCH_HANG = { _models: MODELS_HANG };
const launchScene = (card, note, o, launch, extra = {}) => both(`new-launch${card}`, LAUNCH_HANG[card] ? NEW_ON_APP : NEW_POPUP, (tk) => {
  const view = () => newSessionView({ ...newModel({ advanced: true, inputs: { name: TX.new.limits }, ...o }), launch, ...extra }, tk, LANG, handlers());
  return { about: LX.about, note, estimate: LAUNCH_HEIGHTS[card], build: () => (LAUNCH_HANG[card] ? onApp(tk, view(), LAUNCH_HANG[card]) : view()) };
});
launchScene("", LX.claude, {}, CLAUDE_LAUNCH);
launchScene("_perms", LX.permOpen, { list: "perm" }, CLAUDE_LAUNCH);
launchScene("_models", LX.modelOpen, { list: "model" }, CLAUDE_LAUNCH);
launchScene("_codex", LX.codexPerm, { agent: "codex", list: "perm" }, CODEX_LAUNCH);
launchScene("_haiku", LX.haiku, {}, launchView("claude", pick({ model: "haiku" }), CLAUDE_CTX));
launchScene("_resume", LX.resume, { where: WORKTREE, inputs: { name: RESUMED.name, task: RESUMED.task, branch: resumeBranch(RESUMED) } },
  CLAUDE_LAUNCH, { resume: true });
