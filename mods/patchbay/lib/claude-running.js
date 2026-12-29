import { settingsSaid } from "./claude-said.js";

const text = (v) => (typeof v === "string" && v ? v : null);

export const nothingRun = () => ({ model: null, effort: null, chosen: false, mode: null, closed: false });

function replied(running, rec) {
  const model = text(rec.requestedModel) ?? text(rec.message?.model);
  if (!model || rec.message?.model === "<synthetic>") return running;
  return { ...running, model, effort: text(rec.perTurnEffort) ?? text(rec.effort) ?? running.effort, chosen: false };
}

function said(running, rec) {
  const chosen = rec.type === "user" ? settingsSaid(rec.message?.content) : null;
  if (!chosen) return running;
  return { ...running, model: chosen.model ?? running.model, effort: chosen.effort ?? running.effort, chosen: running.chosen || Boolean(chosen.model) };
}

const CLOSING = "cost-state";

function inMode(running, rec) {
  const named = rec.type === "permission-mode" || rec.type === "user" ? text(rec.permissionMode) : null;
  const mode = named ?? running.mode, closed = rec.type === CLOSING;
  return mode === running.mode && closed === running.closed ? running : { ...running, mode, closed };
}

export function runningAfter(running, rec) {
  if (rec.isSidechain === true) return running.closed ? { ...running, closed: false } : running;
  const now = inMode(running, rec);
  return rec.type === "assistant" ? replied(now, rec) : said(now, rec);
}
