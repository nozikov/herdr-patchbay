import { oneLine } from "./state-lines.js";

export const ASK_LIMITS = Object.freeze({ text: 240, why: 1000, option: 80, options: 5, answer: 4000 });
const ACTIONS = ["put", "change", "done"];

const tooLong = (what, max) => ({ error: `${what} is longer than ${max} characters.` });
const trimmed = (v) => (typeof v === "string" ? v.trim() : "");

function optionsOf(list) {
  const options = [...new Set((Array.isArray(list) ? list : []).map((o) => oneLine(o)).filter(Boolean))];
  if (options.length > ASK_LIMITS.options) return { error: `At most ${ASK_LIMITS.options} ready answers.` };
  return options.some((o) => o.length > ASK_LIMITS.option) ? tooLong("A ready answer", ASK_LIMITS.option) : { options };
}

function wordsOf(args) {
  const text = oneLine(args.text) ?? "", why = trimmed(args.why);
  if (text.length > ASK_LIMITS.text) return tooLong("The question", ASK_LIMITS.text);
  return why.length > ASK_LIMITS.why ? tooLong("The explanation", ASK_LIMITS.why) : { text, why };
}

const sessionRef = (args) => trimmed(args.session) || null;
const DIRECT_ERROR = "--direct needs --session: name the session the answer goes to.";

function putRequest(args, words, ready) {
  return words.text ? { action: "put", ask: { ...words, ...ready }, session: sessionRef(args), direct: args.direct === true } : { error: "The question is empty." };
}

function changeRequest(args, words, ready) {
  const change = { ...(words.text ? { text: words.text } : {}), ...(args.why == null ? {} : { why: words.why }), ...(args.options == null ? {} : ready) };
  const session = sessionRef(args);
  return Object.keys(change).length || session ? { action: "change", id: trimmed(args.id), change, session, direct: args.direct === true } : { error: "Say what to change." };
}

export function askRequest(args) {
  const action = args?.action;
  if (!ACTIONS.includes(action)) return { error: "Unknown request." };
  if (action !== "put" && !trimmed(args.id)) return { error: "Name the question by its number, such as q3." };
  if (action === "done") return { action, id: trimmed(args.id) };
  const words = wordsOf(args), ready = optionsOf(args.options);
  const error = words.error ?? ready.error ?? (args.direct === true && !sessionRef(args) ? DIRECT_ERROR : null);
  if (error) return { error };
  return action === "put" ? putRequest(args, words, ready) : changeRequest(args, words, ready);
}

export function askedSession(cards, worldId, ref) {
  if (!ref) return { session: null, card: null };
  const own = (cards ?? []).filter((c) => c.worldId === worldId);
  const exact = own.find((c) => c.id === ref || (c.address && c.address === ref));
  const named = own.filter((c) => c.name === ref);
  const live = named.filter((c) => !c.closed);
  const card = exact ?? (live.length === 1 ? live[0] : null) ?? (named.length === 1 ? named[0] : null);
  if (card) return { card, session: { id: card.id, name: card.name, address: card.address ?? null } };
  return { error: named.length ? `Several sessions are named "${ref}"; use the terminal address from patchbay-state.` : `No session "${ref}" in your world.` };
}

const toSession = ({ name, address }) => ` The owner's answer goes straight to "${name}"${address ? ` (${address})` : ""}, not to you.`;
export const answerGoesTo = (ask) => (ask?.to && ask.session ? toSession(ask.session) : " The owner's answer comes to you.");
export const takenOffText = (id, n, lost) => `${id} is off the owner's list (${n} open).${lost ? ` The owner had answered, and the answer did not get through: "${lost}".` : ""}`;
export const listedText = (id, n) => `${id} is on the owner's list (${n} open).`;
export const alreadyText = (id) => `This question is on the owner's list already as ${id}; nothing was added. patchbay-ask --change ${id} changes it.`;
export const dismissedText = (id) => `The owner dismissed this question (${id}) without an answer; it was not added again. Ask anew only when something has changed, and say what.`;
export const ASKS_ITSELF = " That session is asking the owner in its own tab too: if it is the same thing, take yours off with --done.";
export const ASK_COORDINATOR_ERROR = "Only a world's coordinator and the topics it started (patchbay-start --talk) put questions on the owner's list. Ask the owner in your own tab, or tell the coordinator with patchbay-report.";
export const ASK_STARRED_ERROR = "The owner leads this session: ask in your own chat, in plain words, not on the list.";
export const TALK_ASKED = " The answer comes to you as a message; end your turn and wait for it. If the owner writes in your own chat instead, the question leaves the list: put it again if it is still open.";
export const notYours = (id) => `Question "${id}" is not yours; a topic changes and takes off only its own.`;
export const ASKS_NOT_READ = "Questions waiting for the owner: the list is not read yet; run patchbay-state again in a few seconds before you ask anything.";
export const ASK_UNSAVED_ERROR = "Patchbay could not write the owner's list; try again.";
