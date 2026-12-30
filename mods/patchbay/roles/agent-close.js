import { shared } from "herdr";
import { askerOf } from "../lib/state-summary.js";
import { ASKS_UNREAD_ERROR, askedRefusal, closeRefusal, closeTarget } from "../lib/session-close.js";
import { staleBoot } from "../lib/jump.js";
import { underRoots } from "../lib/tree.js";
import { repoFolders } from "../lib/worktrees.js";
import { closeAndRemove } from "./finish.js";
import { forgetBlock } from "./block-news.js";
import { NOT_LISTED, ANSWER_LATER } from "./agent-asks.js";
import { writeAnswer } from "../io.js";
import { SESSIONS_BOARD } from "./shared.js";
import { asksAbout } from "../lib/owner-asks.js";

function closeOptions(view, card, cards) {
  const project = view.config.worlds.flatMap((world) => world.projects).find((item) => item.id === card.projectId);
  const roots = project?.worktreeRoots ?? [], folder = card.dir ?? card.cwd ?? null;
  const dir = underRoots(folder, roots) ? folder : null;
  const session = { ...card, sharedTab: Boolean(card.tab && cards.some((other) => !other.closed && other.id !== card.id && other.tab === card.tab)) };
  return { session, dir, roots, repos: repoFolders(project), force: false, preflight: true,
    sessions: cards.filter((item) => !item.closed), knownKeys: view.knownKeys, lang: view.config.language };
}

function closedTail(dir, result) {
  if (!dir) return ".";
  return result.kept ? `; ${dir} is not a git worktree any more, so nothing was removed there.` : `; worktree ${dir} removed.`;
}

const refusalText = (fw, result) => (result.reason === "changed"
  ? closeRefusal(fw.lang, fw.session.name, fw.info, Boolean(fw.closed)) : result.error);

export const agentCloseMethods = {
  async closeResult(ask, cx) {
    await this.ownerAsksInTime(cx);
    const board = shared(SESSIONS_BOARD), config = this.config;
    if (!config || !Array.isArray(board?.cards) || staleBoot(board, this.keysStart)) return { ok: false, error: NOT_LISTED };
    const cards = board.cards, who = askerOf(config, cards, ask);
    if (who.error || !who.card) return { ok: false, error: "Only a Patchbay session can close sessions." };
    const target = closeTarget(cards, { ...who.card, worldId: who.worldId }, ask.args?.session);
    if (target.error) return { ok: false, error: target.error };
    if (!this.ownerAsks) return { ok: false, error: ASKS_UNREAD_ERROR };
    const card = target.card, open = asksAbout(this.ownerAsks, who.worldId, card);
    if (open.length) return { ok: false, error: askedRefusal(card.name, open, who.coordinator) };
    const options = closeOptions(this, card, cards);
    const result = await closeAndRemove(options, cx);
    if (!result.ok) return { ok: false, error: refusalText(options, result) };
    forgetBlock(card.id);
    return { ok: true, text: `Closed "${card.name}"${closedTail(options.dir, result)}` };
  },

  closeAnswer(ask, cx, name) {
    cx.spawn(async (cx) => { await writeAnswer(name, await this.closeResult(ask, cx)); });
    return ANSWER_LATER;
  },
};
