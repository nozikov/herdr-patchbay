import { writeReportCard } from "../io.js";
import { cardRecord, letterKey } from "../lib/report-card.js";

export function keepCard(cx, { config, text, card, kind, more }) {
  const record = cardRecord(config, card, kind, more);
  cx.spawn(async () => { await writeReportCard(letterKey(text), record); });
}
