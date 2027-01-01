import { cleanSlateRefusal } from "./clean-slate.js";
import { lastTouched } from "./sleep-rules.js";
import { num } from "./record-base.js";

export const CLEAN_SLATE_AT = 100000;
export const CLEAN_QUIET_MS = 1800000;
export const CLEAN_RETRY_MS = 7200000;
export const CLEAN_TRIES = 3;

const AGENTS_WITH_KNOWN_CONTEXT = new Set(["claude"]);
export const contextKnown = (agent) => AGENTS_WITH_KNOWN_CONTEXT.has(agent);

const RESTING = new Set(["idle", "seen"]);

const readByOwner = (facts, record) => num(record?.seenAt) >= Math.max(num(facts.lastAssistantAt), num(record?.finishedAt), num(record?.unreadAt));
const helpersAtWork = (session, facts) => (facts.tasks ?? []).length > 0 || session.commands > 0 || (session.children ?? []).some((c) => c?.state === "working");

const triesOf = (record, id) => (record?.slateTried === id ? num(record.slateTries) || 1 : 0);
export const triesLeft = (record, id) => Math.max(0, CLEAN_TRIES - triesOf(record, id));
const mayTry = (record, id, now) => triesOf(record, id) === 0 || (triesLeft(record, id) > 0 && now - num(record.slateTriedAt) >= CLEAN_RETRY_MS);

export const markOfTry = (record, id, now) => ({ slateTried: id, slateTries: triesOf(record, id) + 1, slateTriedAt: now });
export const NO_TRY = { slateTried: null, slateTries: null, slateTriedAt: null };
export const LAST_TRY = { slateTries: CLEAN_TRIES };

const REFUSALS = [
  ["off", ({ on }) => on !== true],
  ["notNow", ({ session }) => cleanSlateRefusal(session) !== null],
  ["contextUnknown", ({ facts }) => !Number.isFinite(facts?.context)],
  ["small", ({ facts }) => facts.context <= CLEAN_SLATE_AT],
  ["tried", ({ session, record, now }) => !mayTry(record, session.id, now)],
  ["shown", ({ session }) => session.shown === true],
  ["unread", ({ session, facts, record }) => !RESTING.has(session.state) || !readByOwner(facts, record)],
  ["asks", ({ facts }) => facts.pendingAsk === true],
  ["helpers", ({ session, facts }) => helpersAtWork(session, facts)],
  ["quiet", ({ session, record, now }) => now - lastTouched(session, record) < CLEAN_QUIET_MS],
];

export function autoCleanRefusal(input) {
  return REFUSALS.find(([, refuses]) => refuses(input))?.[0] ?? null;
}

const INTERRUPTIONS = new Set(["answerFirst", "busy", "interrupted", "shown", "typed", "unreadable", "commands"]);
export const isInterruption = (kind, isAsked = false) => INTERRUPTIONS.has(kind) && !(isAsked && kind === "answerFirst");
