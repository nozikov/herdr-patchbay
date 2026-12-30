import { levelOf } from "./priority.js";
import { markOf } from "./world-mark.js";
import { ALL_WORLDS } from "./world-filter.js";
import { oneLine } from "./activity.js";

export const QUEUE_SHOWN = 5;
export const QUEUE_KEY = "q:";
const AHEAD_NAMED = 2;
const REASON_MAX = 200;
const foldKey = (worldId) => `queue-${worldId}`;

export const placeWords = (place, t) => t("queue.place", { n: place });

function reasonWords({ key, params, text }, t) {
  const words = key ? t(key, params) : null;
  return words && words !== key ? words : oneLine(text ?? "", REASON_MAX) ?? t("queue.failed.head");
}

function noteOf(row, place, t) {
  if (row.failed) return reasonWords(row.failed, t);
  if (row.kind === "answer") return t("queue.answer");
  if (row.raised) return t("queue.raised");
  const level = t(`priority.${levelOf(row.priority)}`), words = row.kind === "wake" ? t("queue.wake", { level }) : level;
  return place === 1 ? `${words} · ${t("queue.next")}` : words;
}

function rowsOf(rows, world, t) {
  let place = 0;
  return rows.map((row) => {
    const project = (world.projects ?? []).find((p) => p.id === row.projectId);
    if (!row.failed) place += 1;
    return { ...row, priority: levelOf(row.priority), worldId: world.id, worldName: world.name || world.id, project: project ? project.name || project.id : null, ...markOf(world),
      place: row.failed ? null : place, note: noteOf(row, place, t) };
  });
}

function listOf(world, { rows, room }, unfolded, t) {
  const all = rowsOf(rows, world, t), key = foldKey(world.id), open = unfolded.includes(key);
  const waiting = all.filter((row) => !row.failed), failed = all.filter((row) => row.failed);
  const shown = open ? waiting : waiting.slice(0, QUEUE_SHOWN);
  return { world: { id: world.id, name: world.name || world.id, ...markOf(world) }, key, open, room: room ?? null, all, rest: Math.max(0, waiting.length - QUEUE_SHOWN), rows: [...shown, ...failed] };
}

export function queueView(queue, config, { picked = ALL_WORLDS, unfolded = [], t }) {
  const worlds = (config?.worlds ?? []).filter((world) => queue?.worlds?.[world.id]?.rows?.length);
  const all = worlds.map((world) => listOf(world, queue.worlds[world.id], unfolded, t));
  const lists = picked === ALL_WORLDS ? all : all.filter((list) => list.world.id === picked);
  const rooms = new Set(lists.map((list) => list.room));
  return { lists, total: lists.reduce((n, list) => n + list.all.length, 0), room: rooms.size === 1 ? [...rooms][0] : null, starts: all.flatMap((list) => list.all).filter((row) => row.kind === "start") };
}

export const queuedRow = (queue, id) => Object.values(queue?.worlds ?? {}).flatMap((world) => world.rows).find((row) => row.id === id) ?? null;

export function queueMenu(row) {
  if (!row) return [];
  if (row.kind === "answer") return [["startNow"]];
  return [["startNow", "priority"], ["unqueue"]];
}

function aheadWords(row, all, t) {
  if (row.failed) return null;
  const ahead = all.filter((other) => !other.failed && other.place < row.place);
  if (!ahead.length) return null;
  const names = ahead.slice(0, AHEAD_NAMED).map((other) => (other.kind === "answer" ? t("queue.ahead.answer", { name: other.name }) : t("queue.ahead.one", { name: other.name })));
  const rest = ahead.length - names.length;
  return t("queue.ahead", { names: names.join(", ") }) + (rest > 0 ? ` ${t("queue.ahead.more", { n: rest })}` : "");
}

export function queuePeek(row, all, glyph, t) {
  const words = row.failed ? t("queue.failed.head") : placeWords(row.place, t);
  return { title: row.name, project: [row.worldName, row.project].filter(Boolean).join(" · "), more: aheadWords(row, all, t),
    items: [{ kind: "self", id: row.id, state: "idle", glyph, name: words, word: t(`priority.${row.priority}`), task: row.task ?? null, text: (row.failed ? row.note : row.brief) ?? null, cwd: null }] };
}
