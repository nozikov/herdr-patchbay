import { answerDelivered, answerFailed, answerText, answersToSend } from "../lib/owner-asks.js";
import { t } from "../lib/i18n.js";
import { ANSWER_TRY_MS } from "../lib/coordinator-report.js";

const HC_BLOCKED = 9;
const keyOf = ({ worldId, ask }) => `${worldId}/${ask.id}/${ask.at}`;
const failedBecause = (entry, target) => {
  if (!target) return "asks.failed.gone";
  if (entry.unsure) return "asks.failed.unsure";
  return entry.code === HC_BLOCKED ? "asks.failed.asking" : "asks.failed.failed";
};

export const ownerAnswersMethods = {
  queueAnswers(cx) {
    if (!this.ownerAsks) { cx.spawn(() => this.loadOwnerAsks()); return; }
    if (this.answersGone.size) cx.spawn(() => this.strikeAnswered());
    const wanted = new Map(answersToSend(this.ownerAsks).map((x) => [keyOf(x), x]));
    this.reportsWaiting = this.reportsWaiting.filter((entry) => !entry.ask || entry.sending || wanted.has(keyOf(entry)));
    for (const entry of this.reportsWaiting) if (entry.ask) wanted.delete(keyOf(entry));
    for (const [key, { worldId, ask, open }] of wanted) {
      if (!this.answersGone.has(key)) this.reportsWaiting.push({ worldId, ask, text: answerText(open), until: Date.now() + ANSWER_TRY_MS });
    }
  },

  async answersSent(entries) {
    const answers = entries.filter((entry) => entry.ask);
    for (const entry of answers) this.answersGone.set(keyOf(entry), entry);
    if (answers.length) await this.strikeAnswered();
  },

  async strikeAnswered() {
    for (const [key, { worldId, ask }] of [...this.answersGone]) {
      const r = await this.editOwnerAsks((doc) => answerDelivered(doc, worldId, ask.id, ask.at));
      if (!r.error) this.answersGone.delete(key);
    }
  },

  answerExpired(entry, target) {
    const { worldId, ask } = entry;
    return this.editOwnerAsks((doc) => answerFailed(doc, worldId, ask.id, { reason: t(this.config?.language, failedBecause(entry, target)), answeredAt: ask.at }));
  },
};
