import { shared } from "herdr";
import { PHASES, RUN_HELD_MS, itemOf } from "../lib/start-queue.js";
import { failedNews, startedNews } from "../lib/queue-texts.js";
import { WAKE_GIVE_UP_MS, noFolderError, unsureAnswer } from "../lib/session-wake.js";
import { folderExists } from "../io.js";
import { isLive, isOpening, sessionCard } from "./answer-wake.js";
import { canTell } from "./queue-lease.js";
import { SESSIONS_BOARD } from "./shared.js";

const gone = (item) => ({ text: `"${item.name}" is no longer among the sessions, awake or asleep.`, key: "queue.failed.gone" });

export const queueWakeMethods = {
  async runWake(item) {
    const card = sessionCard(shared(SESSIONS_BOARD)?.cards, item.session);
    if (!card) { await this.failQueued(item, gone(item)); return; }
    if (!isLive(card) && (!card.dir || !await folderExists(card.dir))) { await this.failQueued(item, { text: noFolderError(card), key: "queue.failed.folder" }); return; }
    if (!await this.setQueueItem(item.id, { phase: PHASES.starting, since: Date.now() })) return;
    const at = Date.now();
    this.reportsWaiting.push({ worldId: item.worldId, to: { id: card.id, name: card.name }, wake: { item: item.id, at }, granted: true, text: item.text, until: at + WAKE_GIVE_UP_MS });
  },

  followWake(item, cards) {
    if (this.reportsWaiting.some((entry) => entry.wake?.item === item.id) || !canTell(this)) return null;
    const card = sessionCard(cards, item.session);
    if (card && !isLive(card) && isOpening(card)) return null;
    if (!isLive(card)) return { phase: PHASES.waiting, since: Date.now() };
    const reason = { text: unsureAnswer(card).error, key: "queue.failed.unsure" };
    return { phase: PHASES.failed, since: Date.now(), reason, news: failedNews(item, reason.text) };
  },

  wakeOver(id, answer) {
    const item = itemOf(this.queue, id);
    if (!item) return Promise.resolve();
    this.queueRuns.set(id, Date.now() + RUN_HELD_MS);
    const done = answer.ok ? this.setQueueItem(id, { phase: PHASES.over, news: startedNews(item, /\((\S+)\)/.exec(answer.text)?.[1]) })
      : this.failQueued(item, { text: answer.error, key: "queue.failed.wake" });
    return Promise.resolve(done).finally(() => this.queueRuns.delete(id));
  },
};
