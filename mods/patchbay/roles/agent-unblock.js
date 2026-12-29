import { shared, setShared } from "herdr";
import { askerOf } from "../lib/state-summary.js";
import { unblockTarget, unblockedAnswer, notUnblocked, UNBLOCK_COORDINATOR_ERROR } from "../lib/session-blocks.js";
import { staleBoot } from "../lib/jump.js";
import { writeAnswer } from "../io.js";
import { NOT_LISTED, ANSWER_LATER } from "./agent-asks.js";
import { forgetBlock } from "./block-news.js";
import { SESSIONS_BOARD, PARK_REQ } from "./shared.js";

const LIFT_POLL_MS = 250;
const LIFT_WAIT_MS = 8000;

const stillBlocked = (id) => (shared(SESSIONS_BOARD)?.cards ?? []).some((card) => card.id === id && card.parked);

async function lifted(id, cx) {
  for (let waited = 0; waited < LIFT_WAIT_MS; waited += LIFT_POLL_MS) {
    await cx.sleep(LIFT_POLL_MS);
    if (!stillBlocked(id)) return true;
  }
  return false;
}

export const agentUnblockMethods = {
  async unblockResult(ask, cx) {
    const board = shared(SESSIONS_BOARD), config = this.config;
    if (!config || !Array.isArray(board?.cards) || staleBoot(board, this.keysStart)) return { ok: false, error: NOT_LISTED };
    const who = askerOf(config, board.cards, ask);
    if (who.error || !who.card || !who.coordinator) return { ok: false, error: UNBLOCK_COORDINATOR_ERROR };
    const { card, error } = unblockTarget(board.cards, who.worldId, ask.args?.session);
    if (error) return { ok: false, error };
    setShared(PARK_REQ, { at: Date.now(), id: card.id, kind: "unpark" });
    if (!(await lifted(card.id, cx))) return { ok: false, error: notUnblocked(card) };
    forgetBlock(card.id);
    return { ok: true, text: unblockedAnswer(card) };
  },

  unblockAnswer(ask, cx, name) {
    cx.spawn(async (cx) => { await writeAnswer(name, await this.unblockResult(ask, cx)); });
    return ANSWER_LATER;
  },
};
