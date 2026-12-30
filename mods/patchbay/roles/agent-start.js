import { shared, home, knownAgents } from "herdr";
import { spaces, terminals } from "./now.js";
import { starter, limitError, startInput, startedText, START_CLAIM_MS, START_LATE_MS } from "../lib/coordinator-start.js";
import { START_NAME_ERROR, START_BRIEF_ERROR, START_OFF_ERROR, TALK_COORDINATOR_ERROR, cannotStart, cannotMakeWorktree } from "../lib/coordinator-texts.js";
import { projectInWorld, noProjectError } from "../lib/state-summary.js";
import { blockedOnTask, blockedTaskError, isCoordinator } from "../lib/session-blocks.js";
import { taskFromBranch } from "../lib/task.js";
import { oneLine } from "../lib/state-lines.js";
import { staleBoot } from "../lib/jump.js";
import { planSession, placeTab, repoOf, ownNewTab } from "../lib/new-session.js";
import { tabOfTerm } from "../lib/term-place.js";
import { t } from "../lib/i18n.js";
import { gitInfo, addWorktree, writeAnswer } from "../io.js";
import { SESSIONS_BOARD } from "./shared.js";
import { ANSWER_LATER, NOT_LISTED } from "./agent-asks.js";
import { openTab, pushPending, queueFirst } from "./new-create.js";
import { defaultAgentFor } from "../lib/agent-pick.js";
import { takenPlaces } from "./answer-wake.js";

const TERMINAL_POLL_MS = 250;
const TERMINAL_WAIT_MS = 5000;
const nonempty = (value) => typeof value === "string" && value.trim();

function startRequest(view, ask) {
  const board = shared(SESSIONS_BOARD), config = view.config;
  if (!config || !Array.isArray(board?.cards) || staleBoot(board, view.keysStart)) return { error: NOT_LISTED };
  const who = starter(config, board.cards, ask);
  if (who.error) return who;
  const args = ask.args ?? {}, world = who.world;
  const project = projectInWorld(world, args.project);
  if (!project) return { error: noProjectError(world, args.project) };
  if (args.talk === true && !isCoordinator(who.card)) return { error: TALK_COORDINATOR_ERROR };
  if (!nonempty(args.name)) return { error: START_NAME_ERROR };
  if (!nonempty(args.brief)) return { error: START_BRIEF_ERROR };
  return { config, cards: board.cards, world, parent: who.card, project, args: { ...args, project: project.id }, until: ask.until };
}

function planError(plan, input) {
  const key = `new.error.${plan.error}`;
  const text = t("en", key, { agent: input.agent, base: plan.base ?? "" });
  return cannotStart(text === key ? plan.error : text);
}

const taskOfStart = (plan, args) => plan.record.task || taskFromBranch(args.branch ?? plan.createWorktree?.branch);

async function startPlan(request) {
  const { args, config, world, cards, parent } = request;
  const input = startInput(args, config, world.name || world.id,
    { name: parent.name, coordinator: parent.coordinates != null || parent.program?.coordinator === true });
  const ex = { home: home(), ...await gitInfo(repoOf(config, args.project, input.repo)),
    sessions: cards.map((card) => ({ cwd: card.dir, branch: card.branch })), programs: await knownAgents() };
  const plan = planSession(input, config, ex);
  if (plan.error) return { error: planError(plan, { ...input, agent: input.agent || defaultAgentFor(config, ex.programs) }) };
  const blocked = blockedOnTask(cards, { worldId: world.id, projectId: args.project, key: taskOfStart(plan, args) });
  if (blocked) return { error: blockedTaskError(blocked) };
  if (plan.createWorktree) {
    const result = await addWorktree(plan.createWorktree);
    if (!result.ok) return { error: cannotMakeWorktree(result.reason || result.error || result.code) };
  }
  return plan;
}

function placeStarted(view, request, plan, claim) {
  const place = placeTab(spaces(), request.config, request.project.id,
    { folder: plan.cwd, argv: plan.agentArgv, name: plan.record.name, focus: false });
  const { where, known } = openTab(place.command, place.args);
  const at = Math.max(Date.now(), (view.lastStartAt ?? 0) + 1);
  view.lastStartAt = at;
  const entry = { at, cwd: plan.cwd, ...plan.record, startedBy: request.world.id, startedFrom: request.parent.id, ...where };
  pushPending(entry);
  queueFirst(plan, entry, known);
  claim.tab = where.tab ?? null;
  return { ...where, known };
}

const tabOf = (where) => where.tab ?? ownNewTab(spaces().flatMap((s) => s.tabs ?? []), where.known, where.tabName)?.id ?? null;

async function terminalFor(where, claim, cx) {
  for (let waited = 0; waited <= TERMINAL_WAIT_MS; waited += TERMINAL_POLL_MS) {
    const tab = tabOf(where);
    if (tab) claim.tab = tab;
    const term = tab ? terminals().find((candidate) => (!candidate.state || candidate.state === "live") && tabOfTerm(candidate) === tab) : null;
    if (term) return term.address;
    if (waited < TERMINAL_WAIT_MS) await cx.sleep(TERMINAL_POLL_MS);
  }
  return null;
}

const failStart = (error) => ({ ok: false, error: cannotStart(oneLine(String(error?.message ?? error))) });

async function runStart(view, request, claim, cx) {
  let plan;
  try {
    plan = await startPlan(request);
    if (plan.error) return { ok: false, error: plan.error };
    if (Date.now() > request.until - START_LATE_MS) {
      const left = plan.createWorktree ? `; the worktree ${plan.cwd} is left in place` : "";
      console.log(`patchbay: start for world "${request.world.id}" outlived its ask; nothing was opened${left}`);
      return { ok: false, error: cannotStart("it took longer than the command waits; nothing was opened") };
    }
  } catch (error) {
    return failStart(error);
  }
  let where;
  try {
    where = placeStarted(view, request, plan, claim);
  } catch (error) {
    return failStart(error);
  }
  let address = null;
  try { address = await terminalFor(where, claim, cx); } catch {}
  return { ok: true, text: startedText({ name: plan.record.name, projectId: request.project.id, plan, address }) };
}

export const agentStartMethods = {
  startAnswer(ask, cx, name) {
    const request = startRequest(this, ask);
    if (request.error) return { ok: false, error: request.error };
    if (!request.config.sessionStarts.on) return { ok: false, error: START_OFF_ERROR };
    const now = Date.now(), worldId = request.world.id;
    this.startsInFlight = (this.startsInFlight ?? []).filter((entry) => now - entry.at < START_CLAIM_MS);
    const busy = takenPlaces(this, request.cards, worldId, now);
    if (busy.length >= request.config.sessionStarts.limit) return { ok: false, error: limitError(request.world, busy) };
    const claim = { worldId, tab: null, name: request.args.name.trim(), at: now };
    this.startsInFlight.push(claim);
    cx.spawn(async (cx) => {
      const answer = await runStart(this, request, claim, cx);
      if (!answer.ok) this.startsInFlight = this.startsInFlight.filter((entry) => entry !== claim);
      await writeAnswer(name, answer);
    });
    return ANSWER_LATER;
  },
};
