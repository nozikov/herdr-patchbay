import { say } from "./phrases.js";

export const talksOf = (published, worldId) => (worldId && Array.isArray(published?.worlds?.[worldId]) ? published.worlds[worldId] : []);

const isOf = (session, talk) => session?.id === talk.id || (talk.formerIds ?? []).includes(session?.id);
export const goesToSession = (ask) => ask?.to === "session" && Boolean(ask.session);
export const talkOfAsk = (talks, ask) => (goesToSession(ask) ? talks.find((talk) => isOf(ask.session, talk)) ?? null : null);

const isDecided = ({ doneAt = 0, turnAt = 0, state }) => doneAt > 0 && doneAt >= turnAt && state !== "waiting";
const hasQuestion = (asks, talk) => asks.some((ask) => goesToSession(ask) && isOf(ask.session, talk));

export const quietTalks = (talks, asks) => talks.filter((talk) => talk.talk && !isDecided(talk) && !hasQuestion(asks, talk));
export const asksOfTalk = (asks, address, talks) => {
  const own = talks.find((talk) => talk.address === address);
  return own ? asks.filter((ask) => talkOfAsk([own], ask)) : [];
};

export const isWorking = (talk) => talk.state === "working" && !talk.asleep;

const RESTING = [
  [({ asleep }) => asleep, "moon", "talks.asleep"],
  [({ state }) => state === "waiting", "wait", "talks.itsDialog"],
  [({ star }) => star, "star", "talks.star"],
  [({ parked }) => parked, "lock", "talks.parked"],
  [() => true, "comment", "talks.said"],
];

export function talkLook(T, talk) {
  if (isWorking(talk)) {
    const doing = talk.star ? T["talks.star"] : talk.words || T["doing.working"];
    return { mark: "run", words: talk.answered ? say(T, "talks.answered", { doing }) : doing };
  }
  const [, mark, key] = RESTING.find(([fits]) => fits(talk));
  return { mark, words: T[key] };
}

export const isHeld = (talk, ask) => typeof talk?.parked === "number" && talk.parked > (ask.answer?.at ?? Infinity);

export function askedState(T, talk) {
  if (talk?.asleep) return T["talks.wakes"];
  return talk?.parked ? T["talks.unblocks"] : null;
}
