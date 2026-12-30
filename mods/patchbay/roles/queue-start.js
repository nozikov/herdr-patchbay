import { shared, home, knownAgents } from "herdr";
import { spaces, terminals } from "./now.js";
import { CHECKOUT_HELD_MS, PHASES, RUN_HELD_MS, askerNow, itemOf, openedTab } from "../lib/start-queue.js";
import { PROJECT_GONE, failedNews, startedNews } from "../lib/queue-texts.js";
import { startInput, startedText } from "../lib/coordinator-start.js";
import { cannotStart, cannotMakeWorktree } from "../lib/coordinator-texts.js";
import { projectInWorld } from "../lib/state-summary.js";
import { blockedOnTask, blockedTaskError } from "../lib/session-blocks.js";
import { taskFromBranch } from "../lib/task.js";
import { oneLine } from "../lib/state-lines.js";
import { planSession, placeTab, repoOf, ownNewTab, slug } from "../lib/new-session.js";
import { tabOfTerm } from "../lib/term-place.js";
import { defaultAgentFor } from "../lib/agent-pick.js";
import { t } from "../lib/i18n.js";
import { addWorktree, folderExists, gitInfo, worktreeIsWhole, writeAnswer } from "../io.js";
import { openTab, pushPending, queueFirst } from "./new-create.js";
import { allTabs, isRunning } from "./start-queue.js";
import { isRunner } from "./queue-lease.js";
import { SESSIONS_BOARD } from "./shared.js";

const TERMINAL_POLL_MS = 250;
const TERMINAL_WAIT_MS = 5000;
const ANSWER_LATEST_MS = 2000;

const boardNow = () => shared(SESSIONS_BOARD)?.cards ?? [];
const trimmed = (value) => String(value ?? "").trim();

function planError(plan, agent) {
  const key = `new.error.${plan.error}`, params = { agent, base: plan.base ?? "" }, words = t("en", key, params);
  return { text: cannotStart(words === key ? plan.error : words), key, params };
}

const madeBefore = ({ worktree, args, name }, branches) => (worktree && worktree.branch === (trimmed(args.branch) || slug(name)) && branches?.includes(worktree.branch) ? worktree : null);

export async function planOf(view, item) {
  const { config } = view, { args, parent } = item;
  const world = config.worlds.find((candidate) => candidate.id === item.worldId), project = world && projectInWorld(world, item.projectId);
  if (!project) return { error: { text: cannotStart(PROJECT_GONE), key: "queue.failed.project" } };
  const input = { ...startInput(args, config, world.name || world.id, parent), priority: item.priority };
  const cards = boardNow(), git = await gitInfo(repoOf(config, project.id, input.repo)), made = madeBefore(item, git?.branches);
  const ex = { home: home(), ...git, sessions: cards.map((card) => ({ cwd: card.dir, branch: card.branch })), programs: await knownAgents() };
  const plan = planSession(made ? { ...input, branch: made.branch, existing: true } : input, config, ex);
  if (plan.error) return { error: planError(plan, input.agent || defaultAgentFor(config, ex.programs)) };
  const task = plan.record.task || taskFromBranch(args.branch ?? plan.createWorktree?.branch);
  const blocked = blockedOnTask(cards, { worldId: world.id, projectId: project.id, key: task });
  if (blocked) return { error: { text: blockedTaskError(blocked), key: "queue.failed.blocked", params: { name: blocked.name } } };
  return { ...plan, made, projectId: project.id };
}

async function makeFolder(view, item, plan) {
  const { createWorktree: tree, made } = plan;
  if (!tree) return null;
  view.queueRuns.set(item.id, Date.now() + CHECKOUT_HELD_MS);
  if (made && await folderExists(tree.path)) return await worktreeIsWhole(tree.path, tree.branch) ? null : { text: cannotMakeWorktree(`the folder ${tree.path} is left from a start that was cut off and is not whole`) };
  if (!made && !await view.setQueueItem(item.id, { worktree: { path: tree.path, branch: tree.branch } })) return { text: cannotStart("Patchbay could not save its queue") };
  const result = await addWorktree(made ? { ...tree, existing: false, local: true } : tree);
  return result.ok ? null : { text: cannotMakeWorktree(result.reason || result.error || result.code) };
}

const holdsRun = (view, item, run) => isRunner(view) && isRunning(view, item.id) && itemOf(view.queue, item.id)?.run === run;

function openedNow(view, item, plan) {
  const place = placeTab(spaces(), view.config, plan.projectId, { folder: plan.cwd, argv: plan.agentArgv, name: plan.record.name, focus: false });
  const { where, known } = openTab(place.command, place.args);
  const at = Math.max(Date.now(), (view.lastStartAt ?? 0) + 1);
  view.lastStartAt = at;
  const entry = { at, cwd: plan.cwd, ...plan.record, startedBy: item.worldId, startedFrom: (askerNow(boardNow(), item.parent) ?? item.parent).id, ...where };
  pushPending(entry);
  queueFirst(plan, entry, known);
  return { where: { ...where, known }, entry };
}

const tabOf = (where) => where.tab ?? ownNewTab(allTabs(), where.known, where.tabName)?.id ?? null;

async function terminalFor(where, onTab, cx) {
  for (let waited = 0; waited <= TERMINAL_WAIT_MS; waited += TERMINAL_POLL_MS) {
    const tab = tabOf(where);
    if (tab) onTab(tab);
    const term = tab ? terminals().find((candidate) => (!candidate.state || candidate.state === "live") && tabOfTerm(candidate) === tab) : null;
    if (term) return term.address;
    if (waited < TERMINAL_WAIT_MS) await cx.sleep(TERMINAL_POLL_MS);
  }
  return null;
}

export const hearsAnswer = ({ ask }) => Boolean(ask) && Date.now() < ask.until - ANSWER_LATEST_MS;

const errorOf = (error) => ({ text: cannotStart(oneLine(String(error?.message ?? error))) });

async function openPlanned(view, item, plan, run) {
  const opening = { at: Date.now(), argv: plan.agentArgv, name: plan.record.name, cwd: plan.cwd, text: plan.firstMessage, record: plan.record, before: allTabs().map((tab) => tab.id), known: boardNow().filter((card) => card.name === item.name).map((card) => card.id) };
  if (!await view.setQueueItem(item.id, { phase: PHASES.opening, since: Date.now(), opening }) || !holdsRun(view, item, run)) return null;
  try { return openedNow(view, item, plan); } catch (error) {
    return openedTab(allTabs(), opening) ? null : { error: errorOf(error) };
  }
}

async function runStart(view, item, cx) {
  const run = `${Date.now()}-${Math.random()}`;
  if (!await view.setQueueItem(item.id, { phase: PHASES.starting, since: Date.now(), run, held: false })) return;
  const plan = await planOf(view, item).catch((error) => ({ error: errorOf(error) }));
  const error = plan.error ?? await makeFolder(view, item, plan).catch(errorOf);
  if (!holdsRun(view, item, run)) return;
  if (error) { await view.failQueued(item, error); return; }
  const opened = await openPlanned(view, item, plan, run);
  if (!opened) return;
  if (opened.error) { await view.failQueued(item, opened.error); return; }
  const { where, entry } = opened;
  let tab = where.tab ?? null;
  await view.setQueueItem(item.id, { phase: PHASES.opened, since: Date.now(), tab, first: entry.at });
  let address = null;
  try { address = await terminalFor(where, (found) => { tab = found; }, cx); } catch {}
  const heard = hearsAnswer(item);
  if (heard) await writeAnswer(item.ask.name, { ok: true, text: startedText({ name: item.name, projectId: plan.projectId, plan, address }) });
  await view.setQueueItem(item.id, { tab, ask: null, news: heard ? null : startedNews(item, address) });
}

export const queueStartMethods = {
  beginQueued(item, cx) {
    this.queueRuns.set(item.id, Date.now() + RUN_HELD_MS);
    cx.spawn(async (cx) => {
      try { await (item.kind === "wake" ? this.runWake(item) : runStart(this, item, cx)); } catch (error) {
        console.log(`patchbay: the queue could not start "${item.name}": ${error?.message ?? error}`);
      }
      this.queueRuns.delete(item.id);
      this.reportsTick(cx);
    });
  },

  async failQueued(item, reason) {
    if (hearsAnswer(item)) {
      await this.dropQueueItem(item.id);
      await writeAnswer(item.ask.name, { ok: false, error: reason.text });
      return;
    }
    await this.setQueueItem(item.id, { phase: PHASES.failed, since: Date.now(), reason, ask: null, force: false, news: failedNews(item, reason.text) });
  },
};
