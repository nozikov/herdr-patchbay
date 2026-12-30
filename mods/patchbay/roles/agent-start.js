import { shared } from "herdr";
import { starter } from "../lib/coordinator-start.js";
import { START_NAME_ERROR, START_BRIEF_ERROR, START_OFF_ERROR, TALK_COORDINATOR_ERROR } from "../lib/coordinator-texts.js";
import { PRIORITY_ERROR, QUEUE_NOT_READ, QUEUE_NOT_SAVED, alreadyQueued, alreadyRuns, alreadyStarting, queuedText, taskQueued } from "../lib/queue-texts.js";
import { PHASES, changeItem, isInFlight, isWaiting, itemOf, newItem, sameRequest, waitingIn } from "../lib/start-queue.js";
import { projectInWorld, noProjectError } from "../lib/state-summary.js";
import { isCoordinator } from "../lib/session-blocks.js";
import { USUAL, isLevel } from "../lib/priority.js";
import { findTask, lookupKey } from "../lib/tasks-start.js";
import { staleBoot } from "../lib/jump.js";
import { readTasks, writeAnswer } from "../io.js";
import { SESSIONS_BOARD } from "./shared.js";
import { ANSWER_LATER, NOT_LISTED } from "./agent-asks.js";
import { takenPlaces } from "./answer-wake.js";
import { planOf } from "./queue-start.js";
import { isRunning, startsNow } from "./start-queue.js";

const nonempty = (value) => typeof value === "string" && value.trim();
const refused = (error) => ({ ok: false, error });

function wrongArgs(args, card) {
  if (args.talk === true && !isCoordinator(card)) return TALK_COORDINATOR_ERROR;
  if (!nonempty(args.name)) return START_NAME_ERROR;
  if (!nonempty(args.brief)) return START_BRIEF_ERROR;
  return args.priority == null || isLevel(args.priority) ? null : PRIORITY_ERROR;
}

function startRequest(view, ask) {
  const board = shared(SESSIONS_BOARD), config = view.config;
  if (!config || !Array.isArray(board?.cards) || staleBoot(board, view.keysStart)) return { error: NOT_LISTED };
  const who = starter(config, board.cards, ask);
  if (who.error) return who;
  const args = ask.args ?? {}, { world, card } = who;
  const project = projectInWorld(world, args.project);
  if (!project) return { error: noProjectError(world, args.project) };
  const error = wrongArgs(args, card);
  if (error) return { error };
  if (!config.sessionStarts.on) return { error: START_OFF_ERROR };
  return { cards: board.cards, worldId: world.id, projectId: project.id, name: args.name.trim(), task: args.task ?? null, args: { ...args, project: project.id },
    parent: { id: card.id, name: card.name, coordinator: isCoordinator(card) } };
}

async function taskLevel({ task, args }) {
  const look = args.priority ? null : lookupKey(task);
  if (look?.kind !== "jira") return args.priority ?? USUAL;
  try { return findTask(await readTasks(), look, null)?.priority ?? USUAL; } catch { return USUAL; }
}

const placeOf = (view, item) => waitingIn(view.queue, item.worldId, Date.now()).findIndex((other) => other.id === item.id) + 1;

async function answerSame(view, { item, by }, request) {
  if (by === "task") return refused(taskQueued(item, request.task));
  if (isInFlight(item) || isRunning(view, item.id)) return { ok: true, text: alreadyStarting(item) };
  const level = request.args.priority, changed = Boolean(level) && level !== item.priority;
  if (changed && !await view.setQueueItem(item.id, { priority: level })) return refused(QUEUE_NOT_SAVED);
  return { ok: true, text: alreadyQueued(itemOf(view.queue, item.id) ?? item, placeOf(view, item), changed) };
}

const runningTwin = ({ cards, worldId, projectId, name }) => cards.find((card) => !card.closed && card.address && card.startedBy === worldId && card.projectId === projectId && card.name === name);

function putInLine(view, request, { ask, name, priority }) {
  const { cards, worldId, projectId, args, parent } = request, at = Math.max(Date.now(), (view.queuedAt ?? 0) + 1);
  view.queuedAt = at;
  const fresh = newItem({ id: `q${at}`, at, kind: "start", worldId, projectId, name: request.name, args, parent, priority });
  const saved = view.editQueue((doc) => {
    const same = sameRequest(doc, request)?.item, kept = same ? changeItem(doc, same.id, { phase: PHASES.over, news: null }) : doc;
    const item = same?.worktree ? { ...fresh, worktree: same.worktree } : fresh;
    const next = { ...kept, items: [...kept.items, item] };
    const begins = startsNow(view, next, cards).some((x) => x.id === item.id);
    return begins ? changeItem(next, item.id, { ask: { name, until: ask.until } }) : next;
  });
  return { id: fresh.id, saved };
}

async function lineUp(view, request, asked, cx) {
  const same = sameRequest(view.queue, request);
  if (same && same.item.phase !== PHASES.failed) return answerSame(view, same, request);
  const twin = runningTwin(request);
  if (twin) return refused(alreadyRuns(twin));
  const { id, saved } = putInLine(view, request, asked);
  if (!await saved) return refused(QUEUE_NOT_SAVED);
  view.reportsTick(cx);
  const item = itemOf(view.queue, id);
  if (!item || !isWaiting(item) || isRunning(view, id)) return null;
  if (item.ask) await view.setQueueItem(id, { ask: null });
  cx.spawn(() => answerInLine(view, request, id, asked.name));
  return null;
}

async function answerInLine(view, request, id, name) {
  const { error } = await planOf(view, itemOf(view.queue, id)).catch(() => ({}));
  const item = itemOf(view.queue, id), isStill = Boolean(item) && isWaiting(item) && !isRunning(view, id);
  if (error && isStill && await view.dropQueueItem(id)) { await writeAnswer(name, refused(error.text)); return; }
  if (!item) return;
  const text = isStill ? queuedText(item, { place: placeOf(view, item), taken: takenPlaces(view, request.cards, request.worldId) }) : alreadyStarting(item);
  await writeAnswer(name, { ok: true, text });
}

export const agentStartMethods = {
  async startAnswer(ask, cx, name) {
    const request = startRequest(this, ask);
    if (request.error) return refused(request.error);
    if (!await this.queueInTime(cx)) return refused(QUEUE_NOT_READ);
    const priority = await taskLevel(request);
    const answer = await lineUp(this, request, { ask, name, priority }, cx);
    if (answer) await writeAnswer(name, answer);
    return ANSWER_LATER;
  },
};
