import { num, starOf } from "./record-base.js";
import { isParkedRecord } from "./parked-store.js";
import { isLocal, lastTouched, readsBox } from "./sleep-rules.js";
import { historyAgentOf } from "./history-agents.js";
import { knownId } from "./session-id.js";
import { isOutdated } from "./cli-version.js";

export const UPDATE_QUIET_MS = 3600000;
export const UPDATE_EVERY_MS = 86400000;
export const UPDATE_HOLD_MS = 180000;
export const UPDATE_PHASE = "update";

export const mayUpdate = (s) => Boolean(s && !s.asleep && !s.closed && isLocal(s.address) && knownId(s.id) && historyAgentOf(s.agent));
export const updatesAlone = (agent) => readsBox(agent);

const isQuestionOpen = (s, facts) => s.state === "waiting" || Boolean(s.question) || facts?.pendingAsk === true;
const helpersAtWork = (s, facts) => (facts?.tasks ?? []).length > 0 || s.commands > 0 || (s.children ?? []).some((c) => c?.state === "working");

const SESSION_REFUSALS = [
  ["gone", ({ session }) => !mayUpdate(session)],
  ["unread", ({ facts }) => !facts],
  ["parked", ({ record }) => isParkedRecord(record)],
  ["working", ({ session }) => session.state === "working"],
  ["asks", ({ session, facts }) => isQuestionOpen(session, facts)],
  ["commands", ({ session, facts }) => helpersAtWork(session, facts)],
];

const firstOf = (refusals, input) => refusals.find(([, refuses]) => refuses(input))?.[0] ?? null;

export const sessionRefusal = (input) => firstOf(SESSION_REFUSALS, input);

export const heldByDaemon = (agent, argv) => agent === "codex" && !(argv ?? []).includes("--no-daemon");

const PLACE_REFUSALS = [
  ["folder", ({ cwd }) => !cwd],
  ["shell", ({ shell }) => !shell],
  ["daemon", ({ inDaemon }) => inDaemon],
  ["copies", ({ copies }) => copies > 1],
  ["typed", ({ draft, box }) => draft || box === "typed"],
  ["commands", ({ commands }) => commands !== false],
  ["moved", ({ moved }) => moved],
  ["unreadable", ({ box }) => box !== "empty"],
];

export const placeRefusal = (facts) => firstOf(PLACE_REFUSALS, facts);
export const onlyBoxHolds = (facts) => facts.box === "typed" && placeRefusal({ ...facts, box: "empty" }) === null;

const ALONE_REFUSALS = [
  ["off", ({ on }) => on !== true],
  ["ordinary", ({ session }) => session?.coordinates == null],
  ["led", ({ record }) => starOf(record).star === true],
  ["same", ({ versions }) => !isOutdated(versions)],
  ["tried", ({ record, versions }) => record?.updatedTo === versions.installed],
  ["blind", ({ session }) => !updatesAlone(session.agent)],
  ["today", ({ record, now }) => now - num(record?.updatedAt) < UPDATE_EVERY_MS],
  ["shown", ({ session }) => session.shown === true],
  ["quiet", ({ session, record, now }) => now - lastTouched(session, record) < UPDATE_QUIET_MS],
];

export const aloneRefusal = (input) => firstOf(ALONE_REFUSALS, input) ?? sessionRefusal(input);

export const isUpdating = (slates, id, now) => (Array.isArray(slates) ? slates : []).some((s) => s?.phase === UPDATE_PHASE && s.id === id && now < s.until);
