import { time, cleanWords, listOf } from "../words.js";
import { splitModel } from "./config.js";
import { step } from "./steps.js";

const TYPED_WORDS = /^<USER_REQUEST>\n?([\s\S]*?)\n?<\/USER_REQUEST>/;

function personWords(line) {
  const content = String(line.content ?? "");
  const said = cleanWords(TYPED_WORDS.exec(content)?.[1] ?? content), images = listOf(line.media).length;
  return said || images ? { text: "", ...said, images } : null;
}

export const isPrompt = (line) => line?.type === "USER_INPUT" && personWords(line) !== null;

function fromAgent(line, off, at) {
  const used = Number.isFinite(line.input_tokens) ? line.input_tokens + (line.cache_read_tokens ?? 0) : undefined;
  return [
    { type: "spent", at },
    { type: "note", id: `n${off}`, text: line.thinking, at },
    { type: "reply", id: `a${off}`, text: line.content, at },
    { type: "model", patch: { ...(line.model ? { ...splitModel(line.model), at } : {}), used } },
    ...listOf(line.tool_calls).map((call, i) => ({ type: "call", id: `s${line.step_index + 1 + i}`, off, step: step(String(call?.name ?? ""), call?.args ?? {}) })),
  ];
}

const BY_TYPE = {
  USER_INPUT(line, off, at) {
    const said = personWords(line);
    return said ? [{ type: "person", id: `u${off}`, ...said, at }] : [];
  },
  PLANNER_RESPONSE: fromAgent,
  ERROR_MESSAGE: ({ error }, off, at) => (error ? [{ type: "reply", id: `a${off}`, text: String(error), at }] : []),
};

export const read = (line, off) => (Object.hasOwn(BY_TYPE, line.type) ? BY_TYPE[line.type](line, off, time(line.created_at)) : []);
