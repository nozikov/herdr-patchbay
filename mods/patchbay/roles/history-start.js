import { settings, shared, openOverlay, closeOverlay, knownAgents, notify } from "herdr";
import { agents, terminals } from "./now.js";
import { isDark } from "../lib/tokens.js";
import { t } from "../lib/i18n.js";
import { resumePlan, resumeBranch, resumeRepo } from "../lib/history.js";
import { HISTORY_AGENTS, resumeOf } from "../lib/history-agents.js";
import { isStale } from "../lib/jump.js";
import { logAgentOf } from "../lib/live.js";
import { goTarget } from "../lib/children.js";
import { folderExists } from "../io.js";
import { ROWS, TASKS_SIZE, HISTORY_REQ, HISTORY_CLOSED, HISTORY_START, LATE, newerAt, closeIfOpen } from "./shared.js";
import { isMoving } from "./update-hold.js";
import { placedTerminals } from "./placed.js";
import { withMemoryRule } from "./coordinator-memory.js";
import { launchPlan } from "./new-create.js";
import { showRuns } from "./open-tab.js";

const textOrNull = (x) => (typeof x === "string" && x.trim() ? x.trim() : null);

const absolutePath = (p) => typeof p === "string" && p.startsWith("/");

const warn = (lang, key, vars) => notify({ title: t(lang, key, vars), level: "warning" });

async function installedPrograms(lang) {
  try { return await knownAgents(); } catch (e) {
    console.log(`patchbay: history: knownAgents failed: ${e?.message ?? e}`);
    notify({ title: t(lang, "newnow.agentsFailed"), level: "error" });
    return null;
  }
}

async function resumeInPlace(view, req) {
  const config = view.config, lang = config.language;
  if (!absolutePath(req.cwd) || !(await folderExists(req.cwd))) { warn(lang, "history.noFolder"); return; }
  const programs = await installedPrograms(lang);
  if (!programs) return;
  const plan = resumePlan(await withMemoryRule(config, req), config, programs);
  if (plan.error === "no-agent") warn(lang, "newnow.noAgent", { agent: HISTORY_AGENTS[req.agent].name });
  if (!plan.error) launchPlan(view, plan, { quiet: req.quiet === true });
}

function resumeInWorktree(view, req) {
  const resume = resumeOf(req);
  if (!resume) return;
  const branch = resumeBranch({ task: req.task, name: req.name, id: resume.id });
  const repo = resumeRepo(view.config, req.projectId, req.cwd);
  view.openNew(req.projectId, { projectId: req.projectId, where: "worktree", name: req.name, task: req.task, branch, repo, agent: resume.agent, resume });
}

function runningAddress(view, id) {
  const live = view.snapshot().find((a) => a.id === id);
  if (live) return live.address;
  const published = shared(ROWS);
  const address = isStale(published, view.keysStart) ? null : published.rows.find((r) => r.id === id)?.address;
  return address && logAgentOf(terminals().find((x) => x.address === address)) ? address : null;
}

const goToRunning = (address) => showRuns(goTarget(placedTerminals(), agents(), address));

const START_OF_KIND = new Map([
  ["resume", (view, req, cx) => cx.spawn(() => resumeInPlace(view, req))],
  ["worktree", resumeInWorktree],
]);

const startRequest = (req) => ({ ...req, name: textOrNull(req.name), task: textOrNull(req.task), projectId: textOrNull(req.projectId) });

export const historyStartMethods = {
  openHistory(query = null, projectId = null, pick = null) {
    if (closeIfOpen(this, "historyId", HISTORY_CLOSED)) return;
    const q = textOrNull(query), project = textOrNull(projectId), id = textOrNull(pick);
    this.historyId = openOverlay({ mod: "patchbay", kind: "dialog", modal: false, frame: "none", ...TASKS_SIZE,
      props: { role: "history", lang: this.config?.language ?? "en", dark: isDark(this.config?.theme, settings()?.dark),
        density: this.config?.density, boot: this.keysStart ?? null, ...(q ? { query: q } : {}), ...(project ? { projectId: project } : {}),
        ...(id ? { pick: id } : {}) } });
  },

  historyRequestTick() {
    const req = shared(HISTORY_REQ);
    if (!newerAt(req, this.historyReqAt)) return;
    this.historyReqAt = req.at;
    if (Date.now() - req.at > LATE) return;
    const query = textOrNull(req.query), asked = textOrNull(req.projectId), pick = textOrNull(req.id);
    if (this.historyId && shared(HISTORY_CLOSED)?.id !== this.historyId) {
      if (!query && !asked && !pick) return;
      closeOverlay(this.historyId);
    }
    this.historyId = null;
    this.openHistory(query, asked ?? this.focusedProjectId(), pick);
  },

  historyStartTick(cx) {
    const req = shared(HISTORY_START);
    if (!newerAt(req, this.historyStartAt)) return;
    this.historyStartAt = req.at;
    if (Date.now() - req.at > LATE || !this.config) return;
    const start = START_OF_KIND.get(req.kind);
    if (!start || !resumeOf(req)) return;
    if (isMoving(req.id)) return;
    const running = runningAddress(this, req.id);
    if (running && req.quiet) return;
    if (running) goToRunning(running);
    else start(this, startRequest(req), cx);
  },
};
