import { currentActivity } from "./activity.js";
import { ownChatFact } from "./owner-words.js";

export function baseFacts(s, agent, settle, extra = {}) {
  return {
    id: s.id, agent, cwd: s.cwd, branch: s.branch ?? null, title: s.title ?? null,
    firstAt: s.firstAt, lastAt: s.lastAt,
    lastAssistantText: s.lastAssistantText, lastAssistantAt: s.lastAssistantAt, lastUserAt: s.lastUserAt, ownerAt: s.ownerAt,
    ...ownChatFact(s), pendingAsk: false, turns: s.turns, turnState: s.turnState,
    activity: currentActivity(s.open, s.lastKind, settle),
    ...extra,
  };
}
