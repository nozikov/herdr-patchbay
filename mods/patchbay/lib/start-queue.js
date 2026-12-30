import { isObj, num } from "./record-base.js";
import { LEVELS, USUAL, isLevel, levelOf } from "./priority.js";
import { bareKey } from "./session-blocks.js";
import { tabOfTerm } from "./term-place.js";

export const RAISE_EVERY_MS = 7200000;
export const RUN_HELD_MS = 180000;
export const CHECKOUT_HELD_MS = 900000;
export const AT_ONCE = 6;
export const NEWS_KEEP_MS = 86400000;
const RAISED_TO = LEVELS.indexOf("high");
export const PHASES = Object.freeze({ waiting: "waiting", starting: "starting", opening: "opening", opened: "opened", failed: "failed", returned: "returned", over: "over" });
const KNOWN_PHASES = new Set(Object.values(PHASES));
const KINDS = new Set(["start", "wake"]);
const IN_FLIGHT = new Set([PHASES.starting, PHASES.opening, PHASES.opened]);
const LISTED = new Set([PHASES.waiting, PHASES.failed]);

const text = (value) => typeof value === "string" && value !== "";
const isOpening = (opening) => isObj(opening) && text(opening.name) && Array.isArray(opening.before) && isObj(opening.record);
const isWhole = (item) => (item.kind === "wake" ? text(item.session?.id) : text(item.args.brief)) && (item.phase !== PHASES.opening || isOpening(item.opening));
const isItem = (item) => isObj(item) && text(item.id) && text(item.worldId) && text(item.name) && KINDS.has(item.kind)
  && KNOWN_PHASES.has(item.phase) && num(item.at) > 0 && isObj(item.args) && text(item.parent?.id) && isWhole(item);

export const emptyQueue = () => ({ version: 1, items: [] });

export function parseQueue(raw) {
  let doc = null;
  try { doc = JSON.parse(raw); } catch {}
  if (!isObj(doc) || !Array.isArray(doc.items)) return emptyQueue();
  return { version: 1, items: doc.items.filter(isItem).map((item) => ({ ...item, priority: levelOf(item.priority) })) };
}

export function spoiledIn(raw, doc) {
  let items = null;
  try { ({ items } = JSON.parse(raw)); } catch {}
  return Array.isArray(items) ? items.length - doc.items.length : 0;
}

export const serializeQueue = (doc) => `${JSON.stringify(doc, null, 2)}\n`;

export const itemOf = (doc, id) => doc?.items.find((item) => item.id === id) ?? null;
export const isInFlight = (item) => IN_FLIGHT.has(item.phase);
export const isWaiting = (item) => item.phase === PHASES.waiting;
export const isListed = (item) => LISTED.has(item.phase);

export function changeItem(doc, id, change) {
  if (!itemOf(doc, id)) return doc;
  return { ...doc, items: doc.items.map((item) => (item.id === id ? { ...item, ...change } : item)) };
}

export const dropItem = (doc, id) => (itemOf(doc, id) ? { ...doc, items: doc.items.filter((item) => item.id !== id) } : doc);

export function effectiveLevel({ priority, at }, now) {
  const own = LEVELS.indexOf(levelOf(priority));
  if (own <= RAISED_TO) return LEVELS[own];
  return LEVELS[Math.max(RAISED_TO, own - Math.floor(Math.max(0, now - at) / RAISE_EVERY_MS))];
}

export const isRaised = (item, now) => effectiveLevel(item, now) !== levelOf(item.priority);

export function inOrder(items, now) {
  const rank = (item) => LEVELS.indexOf(effectiveLevel(item, now));
  return [...items].sort((a, b) => Number(b.force === true) - Number(a.force === true) || rank(a) - rank(b) || a.at - b.at);
}

export const waitingIn = (doc, worldId, now) => inOrder((doc?.items ?? []).filter((item) => item.worldId === worldId && isWaiting(item)), now);

const sameName = (item, { name, projectId }) => item.name === name && item.projectId === projectId;
const sameTask = (item, { task, args }) => Boolean(bareKey(task)) && bareKey(item.args.task) === bareKey(task) && (item.args.agent ?? null) === (args?.agent ?? null);

export function sameRequest(doc, wanted) {
  const near = (doc?.items ?? []).filter((item) => item.kind === "start" && item.worldId === wanted.worldId && (isInFlight(item) || isListed(item)));
  const named = near.find((item) => sameName(item, wanted));
  if (named) return { item: named, by: "name" };
  const tasked = near.find((item) => item.phase !== PHASES.failed && item.projectId === wanted.projectId && sameTask(item, wanted));
  return tasked ? { item: tasked, by: "task" } : null;
}

const askedWith = ({ priority: _level, cancel: _cancel, project: _project, ...args }) =>
  JSON.stringify(Object.entries(args).filter(([, value]) => value != null && value !== false).sort(([a], [b]) => (a < b ? -1 : 1)));
export const isSameTask = (item, args) => askedWith(item.args) === askedWith(args);
const isCleared = (item, parent, cards) => Boolean(parent.address) && item.parent.address === parent.address && !cards.some((card) => card.id === item.parent.id);
export const isSameAsker = (item, parent, cards) => item.parent.id === parent.id || Boolean(item.parent.coordinator && parent.coordinator) || isCleared(item, parent, cards);
export const askerNow = (cards, parent) => (cards ?? []).find((card) => !card.closed && card.address && card.id === parent.id)
  ?? (parent.address ? (cards ?? []).find((card) => !card.closed && card.address === parent.address) : null) ?? null;

export const sameWake = (doc, sessionId) => (doc?.items ?? []).find((item) => item.kind === "wake" && item.session?.id === sessionId && (isInFlight(item) || isListed(item))) ?? null;

export const newItem = ({ id, at, kind, worldId, projectId, name, args, parent, priority = USUAL, ...rest }) =>
  ({ id, kind, worldId, projectId, name, args, parent, priority: isLevel(priority) ? priority : USUAL, at, phase: PHASES.waiting, since: at, ...rest });

export const claimsOf = (doc) => (doc?.items ?? []).filter((item) => item.kind === "start" && isInFlight(item))
  .map(({ worldId, name, tab, since }) => ({ worldId, name, tab: tab ?? null, at: since }));

export const startingNow = (doc) => (doc?.items ?? []).filter((item) => isInFlight(item) && !item.held).length;

export function nextToStart(doc, { roomIn, isOn, isFreeOfRoom, now }) {
  const flying = startingNow(doc);
  const out = [];
  for (const worldId of new Set((doc?.items ?? []).filter(isWaiting).map((item) => item.worldId))) {
    let room = roomIn(worldId);
    for (const item of waitingIn(doc, worldId, now)) {
      if (flying + out.length >= AT_ONCE) return out;
      if (item.force || isFreeOfRoom(item)) { out.push(item); continue; }
      if (!isOn || room <= 0) continue;
      room -= 1;
      out.push(item);
    }
  }
  return out;
}

const endsWith = (list, tail) => tail.length > 0 && tail.every((word, i) => list[list.length - tail.length + i] === word);

export function bornTab(terms, { at, argv, cwd, before }, taken) {
  if (!at || !Array.isArray(argv)) return null;
  const isOurs = (term) => !term.parent && num(term.created_ms) >= at && term.cwd === cwd && endsWith(term.argv ?? [], argv);
  return (terms ?? []).filter(isOurs).map(tabOfTerm).find((tab) => tab && !before.includes(tab) && !taken.includes(tab)) ?? null;
}

export function openedTab(tabs, { name, before }) {
  const fresh = (tabs ?? []).filter((tab) => tab.named && tab.name === name && !before.includes(tab.id));
  return fresh.length === 1 ? fresh[0] : null;
}
