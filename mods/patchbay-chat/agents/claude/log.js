import { time, cleanWords, askQuestions, joined, listOf, textsIn, countOf } from "../words.js";
import { claudeStep } from "../steps.js";
import { settingsSaid } from "./local-output.js";
import { modeOf } from "./mode.js";
import { typedAnswers } from "./typed-answers.js";

const PICTURE_SOURCE = /\[Image: source: ([^\]\n]+)\]/g;
const PICTURE_MARKS = /\[Image: source: [^\]\n]+\]|\[Image #\d+\]\s*/g;
const TURN_OVER = new Set(["end_turn", "stop_sequence"]);
const NO_MODEL = "<synthetic>";
const HIDDEN_FROM_PERSON = ["isMeta", "isCompactSummary", "isVisibleInTranscriptOnly"];

const picturePaths = (text) => [...text.matchAll(PICTURE_SOURCE)].map(([, path]) => path.trim()).filter((path) => path[0] === "/");
const bySomeoneElse = (origin) => Boolean(origin?.kind) && origin.kind !== "human";
const results = (content) => listOf(content).filter((b) => b?.type === "tool_result");

function personWords(content) {
  if (typeof content === "string") return cleanWords(content);
  if (!Array.isArray(content) || results(content).length) return null;
  const texts = textsIn(content), files = texts.flatMap(picturePaths);
  const images = countOf(content, "image") || files.length;
  const said = texts.map((text) => cleanWords(images ? text.replace(PICTURE_MARKS, "") : text)).filter(Boolean);
  if (!said.length && !images) return null;
  return { text: joined(said.map((s) => s.text)), images, ...(said.length ? { from: said[0].from } : {}), ...(files.length ? { files } : {}) };
}

export function isPrompt(line) {
  if (line?.type !== "user" || line.isSidechain || HIDDEN_FROM_PERSON.some((mark) => line[mark])) return false;
  return !bySomeoneElse(line.origin) && personWords(line.message?.content) !== null;
}

function picturesOfTheLast(line) {
  const content = line.message?.content, texts = Array.isArray(content) ? content.map((b) => b?.text ?? b) : [content];
  const onlyMarks = texts.length > 0 && texts.every((text) => typeof text === "string" && !text.replace(PICTURE_SOURCE, "").trim());
  return onlyMarks ? [{ type: "pictures", after: line.parentUuid, files: texts.flatMap(picturePaths) }] : [];
}

function answered(line, off, at) {
  const events = results(line.message.content).map((b) => ({ type: "result", id: String(b.tool_use_id ?? ""), off, answered: true,
    pictures: countOf(b.content, "image"), failed: Boolean(b.is_error) }));
  const text = joined(typedAnswers(line.toolUseResult));
  return text ? [...events, { type: "typed", id: `ua${off}`, text, at }] : events;
}

function fromPerson(line, off, at) {
  const content = line.message?.content;
  if (line.origin?.kind === "task-notification") return [];
  if (line.isMeta) return picturesOfTheLast(line);
  if (HIDDEN_FROM_PERSON.some((mark) => line[mark])) return [];
  if (results(content).length) return answered(line, off, at);
  const said = bySomeoneElse(line.origin) ? null : personWords(content);
  return said ? [{ type: "person", id: `u${off}`, uuid: line.uuid, ...said, at }] : [];
}

function typedMidTurn({ attachment, timestamp }, off) {
  if (attachment?.type !== "queued_command" || attachment.commandMode !== "prompt" || bySomeoneElse(attachment.origin)) return [];
  const said = personWords(attachment.prompt);
  return said ? [{ type: "person", midTurn: true, id: `u${off}`, ...said, at: time(attachment.timestamp ?? timestamp) }] : [];
}

const TOKENS_IN_CONTEXT = ["input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens", "output_tokens"];
const contextTokens = (usage) => TOKENS_IN_CONTEXT.reduce((sum, name) => sum + (usage[name] ?? 0), 0);

function ranOn(line, message, part, at) {
  if (!message.model || message.model === NO_MODEL) return [];
  const usage = message.usage ?? {};
  return [
    { type: "model", patch: { model: message.model, effort: line.perTurnEffort ?? undefined, speed: usage.speed ?? undefined, used: contextTokens(usage) || undefined, at } },
    { type: "spent", part, at, tokens: usage.output_tokens, over: TURN_OVER.has(message.stop_reason) },
  ];
}

const THOUGHTS = new Set(["thinking", "redacted_thinking"]);
const thoughtInWords = (b) => b?.type === "thinking" && Boolean(b.thinking?.trim());

function thinkingNow(line, blocks, off) {
  const newest = blocks.at(-1)?.type;
  if (newest === "text") return [{ type: "thinking", on: false }];
  if (!THOUGHTS.has(newest)) return [];
  const wordless = !blocks.some(thoughtInWords);
  return [{ type: "thinking", on: true }, ...(wordless ? [{ type: "thought", off, ms: line.thinkingDurationMs }] : [])];
}

function question(call, input, off) {
  const text = joined(listOf(input?.questions).map((q) => q?.question));
  return text ? [{ type: "question", id: call, item: { kind: "ask", id: `q${off}`, text, call, questions: askQuestions(input.questions) } }] : [];
}

function toolUse(block, off, at) {
  const id = String(block.id);
  if (block.name === "AskUserQuestion") return question(id, block.input, off);
  return [{ type: "call", id, off, at, step: claudeStep(String(block.name ?? ""), block.input ?? {}) }];
}

function blockEvents(block, place, { part, off, at }) {
  if (thoughtInWords(block)) return [{ type: "note", id: `n${place ? `${place}.` : ""}${off}`, text: block.thinking, at }];
  if (block?.type === "text") return [{ type: "reply", id: `a${off}`, part, text: block.text, at }];
  return block?.type === "tool_use" ? toolUse(block, off, at) : [];
}

function fromAgent(line, off, at) {
  const message = line.message ?? {}, blocks = listOf(message.content);
  if (line.isApiErrorMessage) {
    const text = textsIn(blocks).join("\n");
    return text ? [{ type: "error", id: `e${off}`, text }] : [];
  }
  const part = String(message.id ?? line.uuid);
  return [...ranOn(line, message, part, at), ...thinkingNow(line, blocks, off),
    ...blocks.flatMap((block, place) => blockEvents(block, place, { part, off, at }))];
}

function settings(line, at) {
  const mode = modeOf(line), set = line.type === "user" ? settingsSaid(line.message?.content) : null;
  const patches = [mode && { mode }, set && { ...set, at, ...(set.alias ? { aliasAt: at } : {}) }].filter(Boolean);
  return patches.map((patch) => ({ type: "model", patch }));
}

const BY_TYPE = { user: fromPerson, assistant: fromAgent, attachment: typedMidTurn };

export function read(line, off) {
  if (line.isSidechain) return [];
  const at = time(line.timestamp), events = settings(line, at);
  return Object.hasOwn(BY_TYPE, line.type) ? [...events, ...BY_TYPE[line.type](line, off, at)] : events;
}
