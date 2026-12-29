import { withRecord } from "./record-base.js";

const NOT_A_FINISH = new Set(["working", "sleeping", "lost"]);

export const workingIds = (sessions) => new Set((sessions ?? []).filter((s) => s.state === "working").map((s) => s.id));

const finishedNow = (s, wasWorking) => wasWorking.has(s.id) && !NOT_A_FINISH.has(s.state) && s.blocking !== true;

export function noteFinished(store, sessions, wasWorking, now) {
  let next = store;
  for (const s of sessions ?? []) if (finishedNow(s, wasWorking)) next = withRecord(next, s.id, { finishedAt: now });
  return next;
}
