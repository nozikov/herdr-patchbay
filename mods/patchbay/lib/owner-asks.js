import { ageWords, oneLine } from "./state-lines.js";

export const ASKS_MAX = 30;
export const DISMISSED_SHOWN_MS = 7 * 24 * 3600 * 1000;
const DISMISSED_KEPT = 20;

const isObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const isAsk = (a) => isObject(a) && typeof a.id === "string" && typeof a.text === "string" && Number.isFinite(a.at);
const asksIn = (list) => (Array.isArray(list) ? list.filter(isAsk) : []);
const NO_WORLD = Object.freeze({ next: 1, open: [], dismissed: [] });
const worldIn = (w) => ({ next: Number.isInteger(w.next) ? w.next : 1, open: asksIn(w.open), dismissed: asksIn(w.dismissed) });

export function parseAsks(text) {
  let doc = null;
  try { doc = JSON.parse(text ?? "null"); } catch {}
  const worlds = isObject(doc?.worlds) ? doc.worlds : {};
  return { version: 1, worlds: Object.fromEntries(Object.entries(worlds).filter(([, w]) => isObject(w)).map(([id, w]) => [id, worldIn(w)])) };
}

export const serializeAsks = (doc) => `${JSON.stringify(doc, null, 1)}\n`;

const worldOf = (doc, id) => (Object.hasOwn(doc.worlds, id) ? doc.worlds[id] : NO_WORLD);
const withWorld = (doc, id, change) => ({ ...doc, worlds: { ...doc.worlds, [id]: { ...worldOf(doc, id), ...change } } });
export const openAsks = (doc, worldId) => worldOf(doc, worldId).open;
const askOf = (doc, worldId, id) => openAsks(doc, worldId).find((a) => a.id === id) ?? null;

export const dismissedAsks = (doc, worldId, now) => worldOf(doc, worldId).dismissed.filter((a) => now - a.dismissedAt <= DISMISSED_SHOWN_MS);

const plain = (text) => text.toLowerCase().replace(/[\s\p{P}]+/gu, " ").trim();
const sameSession = (a, b) => (a && b ? a.id === b.id || Boolean(a.address && a.address === b.address) : !a && !b);
const sameAsk = (a, b) => plain(a.text) === plain(b.text) && sameSession(a.session, b.session);

export function putAsk(doc, worldId, ask, at) {
  const world = worldOf(doc, worldId);
  const had = world.open.find((a) => sameAsk(a, ask));
  if (had) return { doc, id: had.id, already: true };
  const refused = dismissedAsks(doc, worldId, at).find((a) => sameAsk(a, ask));
  if (refused) return { doc, id: refused.id, dismissedAt: refused.dismissedAt };
  if (world.open.length >= ASKS_MAX) return { doc, error: `The owner's list holds at most ${ASKS_MAX} questions; take off what is settled first.` };
  const id = `q${world.next}`;
  return { id, doc: withWorld(doc, worldId, { next: world.next + 1, open: [...world.open, { id, ...ask, at }] }) };
}

const noAsk = (id) => ({ error: `No open question "${id}"; patchbay-state lists them.` });
const replaced = (doc, worldId, id, make) => withWorld(doc, worldId, { open: openAsks(doc, worldId).map((a) => (a.id === id ? make(a) : a)) });
const without = (doc, worldId, id) => openAsks(doc, worldId).filter((a) => a.id !== id);

export function changeAsk(doc, worldId, id, change) {
  const ask = askOf(doc, worldId, id);
  if (!ask) return noAsk(id);
  if (ask.answer) return { error: `The owner has answered ${id} already; the answer is on its way to you.` };
  return { id, doc: replaced(doc, worldId, id, (a) => ({ ...a, ...change })) };
}

export function withdrawAsk(doc, worldId, id) {
  return askOf(doc, worldId, id) ? { id, doc: withWorld(doc, worldId, { open: without(doc, worldId, id) }) } : noAsk(id);
}

export function dismissAsk(doc, worldId, id, at) {
  const ask = askOf(doc, worldId, id);
  if (!ask) return doc;
  const { answer: _gone, ...kept } = ask;
  return withWorld(doc, worldId, { open: without(doc, worldId, id),
    dismissed: [...worldOf(doc, worldId).dismissed, { ...kept, dismissedAt: at }].slice(-DISMISSED_KEPT) });
}

export function answerAsk(doc, worldId, id, text, at) {
  const words = String(text ?? "").trim();
  return words && askOf(doc, worldId, id) ? replaced(doc, worldId, id, (a) => ({ ...a, answer: { text: words, at } })) : doc;
}

export function takeBack(doc, worldId, id) {
  return askOf(doc, worldId, id)?.answer ? replaced(doc, worldId, id, ({ answer: _gone, ...a }) => a) : doc;
}

export function answersToSend(doc) {
  return Object.entries(doc.worlds).flatMap(([worldId, w]) => w.open.filter((open) => open.answer && !open.answer.failed)
    .map((open) => ({ worldId, open, ask: { id: open.id, at: open.answer.at } }))).sort((a, b) => a.ask.at - b.ask.at);
}

export function answerFailed(doc, worldId, id, { reason, answeredAt }) {
  return askOf(doc, worldId, id)?.answer?.at === answeredAt ? replaced(doc, worldId, id, (a) => ({ ...a, answer: { ...a.answer, failed: reason } })) : doc;
}

export function answerDelivered(doc, worldId, id, answeredAt) {
  return askOf(doc, worldId, id)?.answer?.at === answeredAt ? withWorld(doc, worldId, { open: without(doc, worldId, id) }) : doc;
}

export const sharedAsks = (doc) => Object.fromEntries(Object.entries(doc.worlds).filter(([, w]) => w.open.length).map(([id, w]) => [id, w.open]));

export const answerText = (ask) => `[Owner's answer to ${ask.id}${ask.session ? ` / ${ask.session.name}` : ""}] ${ask.text}\n${ask.answer.text}`;

const aboutWords = (ask) => (ask.session ? ` about "${oneLine(ask.session.name, 60)}"${ask.session.address ? ` (${ask.session.address})` : ""}` : "");
const askLine = (ask, now) => `- ${ask.id} "${oneLine(ask.text, 200)}"${aboutWords(ask)}, ${ageWords(ask.at, now)}${ask.answer ? ", answered, the answer is on its way to you" : ""}`;

export function askLines(doc, worldId, now) {
  const open = openAsks(doc, worldId), dismissed = dismissedAsks(doc, worldId, now);
  if (!open.length && !dismissed.length) return null;
  return [...(open.length ? [`Questions waiting for the owner ${open.length} (patchbay-ask --done <id> takes one off)`, ...open.map((a) => askLine(a, now))] : []),
    ...(dismissed.length ? [`Dismissed by the owner without an answer (do not ask these again) ${dismissed.length}`,
      ...dismissed.map((a) => `- ${a.id} "${oneLine(a.text, 200)}"${aboutWords(a)}`)] : [])];
}
