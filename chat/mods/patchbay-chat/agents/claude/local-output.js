import { modelIdOf } from "./config.js";

const OUTPUT = /^<local-command-stdout>([\s\S]*)<\/local-command-stdout>\s*$/;
const MODEL_SET = /^Set model to `?([A-Z][a-z]+ \d+(?:\.\d+)?)`?(?=\s|$)/;
const EFFORT_WITH_MODEL = /`(\w+)` effort\b/;
const EFFORT_SET = /^Set effort level to (\w+)/;

export function settingsSaid(content) {
  const said = typeof content === "string" ? OUTPUT.exec(content.trim())?.[1] : null;
  if (!said) return null;
  const model = modelIdOf(MODEL_SET.exec(said)?.[1]);
  const effort = (model ? EFFORT_WITH_MODEL : EFFORT_SET).exec(said)?.[1] ?? null;
  if (!model && !effort) return null;
  return { ...(model ? { model, alias: model } : {}), ...(effort ? { effort } : {}) };
}
