import { messageLog } from "../message-log.js";
import { step } from "./steps.js";

const messages = messageLog(step);
export const { isPrompt } = messages;

export function read(line, off) {
  const { role, model, effort } = line.message ?? {};
  if (role !== "model" || typeof model !== "string") return messages.read(line, off);
  return [{ type: "model", patch: { model, effort: effort ?? null, at: Date.now() } }];
}
