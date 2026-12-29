import { parse, time, cleanWords, askQuestions, joined, listOf, countOf } from "../words.js";
import { codexStep } from "./steps.js";

const INJECTED_BY_CLI = /^\s*(# AGENTS\.md instructions|<\/?image\b[^>]*>\s*$|<(environment_context|user_instructions|user_shell_command|turn_aborted|subagent_notification|skill|INSTRUCTIONS)\b)/;
const PICTURE_NUMBER = /\[Image #\d+\]\s*/g;

function typedByThePerson({ content, internal_chat_message_metadata_passthrough: passed }) {
  const items = listOf(content), marks = passed?.content_item_kinds;
  const marked = Array.isArray(marks) && marks.length === items.length;
  const byPerson = (text, i) => (marked ? marks[i] === "user.text" : !INJECTED_BY_CLI.test(text));
  return joined(items.map((item, i) => (item?.type === "input_text" && typeof item.text === "string" && byPerson(item.text, i) ? item.text.trim() : "")));
}

const isMessageOf = (payload, role) => payload?.type === "message" && payload.role === role;

export const isPrompt = (line) => line?.type === "response_item" && isMessageOf(line.payload, "user") && typedByThePerson(line.payload) !== "";

function fromPerson(payload, off, at) {
  const typed = typedByThePerson(payload), images = countOf(payload.content, "input_image");
  const said = cleanWords(images ? typed.replace(PICTURE_NUMBER, "") : typed);
  return said || images ? [{ type: "person", id: `u${off}`, text: "", ...said, images, at }] : [];
}

function fromAgent({ content }, off, at) {
  const text = joined(listOf(content).filter((item) => item?.type === "output_text").map((item) => item.text?.trim()));
  return [{ type: "spent", at }, { type: "reply", id: `a${off}`, text, at }];
}

const reasoning = ({ summary }, off, at) => [{ type: "note", id: `n${off}`, text: joined(listOf(summary).map((s) => String(s?.text ?? "").trim())), at }];

function questionWords({ question, options }) {
  return [question, ...listOf(options).map((o) => `- ${o?.label ?? o}`)].filter(Boolean).join("\n");
}

function asks(call, args, off) {
  const { questions } = (typeof args === "string" ? parse(args) : args) ?? {};
  const text = listOf(questions).map((q) => questionWords(q ?? {})).join("\n\n");
  return text ? [{ type: "question", id: call, item: { kind: "ask", id: `q${off}`, text, call, questions: askQuestions(questions) } }] : [];
}

const ONLY_WAITS = new Set(["wait", "sleep"]);

function toolCall(payload, off, at) {
  if (ONLY_WAITS.has(payload.name)) return [];
  const id = String(payload.call_id ?? payload.id ?? `c${off}`);
  const isQuestion = payload.name === "request_user_input";
  return [{ type: "spent", at, over: false }, ...(isQuestion ? asks(id, payload.arguments, off)
    : [{ type: "call", id, off, step: codexStep(String(payload.name ?? "shell"), payload.arguments ?? payload.input ?? payload.action) }])];
}

const BY_ITEM = { reasoning, function_call: toolCall, custom_tool_call: toolCall, local_shell_call: toolCall };

function byItem(payload, off, at) {
  if (isMessageOf(payload, "user")) return fromPerson(payload, off, at);
  if (isMessageOf(payload, "assistant")) return fromAgent(payload, off, at);
  return Object.hasOwn(BY_ITEM, payload.type) ? BY_ITEM[payload.type](payload, off, at) : [];
}

const ASKING_POLICIES = new Set(["on-request", "untrusted", "on-failure"]);
function modeOf({ approval_policy: policy, sandbox_policy: sandbox }) {
  const full = sandbox?.type === "danger-full-access";
  if (policy === "never") return { key: "mode.never", free: full };
  if (ASKING_POLICIES.has(policy)) return { key: "mode.ask", free: false };
  if (!policy || typeof policy !== "object" || !policy.granular || typeof policy.granular !== "object") return undefined;
  const flags = Object.values(policy.granular);
  return { key: "mode.granular", free: full && flags.length > 0 && flags.every((on) => on === false) };
}

const runsOn = ({ model, effort, reasoning_effort: reasoningEffort }, at, mode) =>
  [{ type: "model", patch: { mode, model: model ?? undefined, effort: effort ?? reasoningEffort ?? undefined, at } }];

function tokens(payload, off) {
  const { last_token_usage: request, model_context_window: window } = payload.info ?? {};
  return [{ type: "spent", part: off, tokens: request?.output_tokens },
    { type: "model", patch: { used: request?.total_tokens ?? undefined, window: window ?? undefined } }];
}

const BY_EVENT = {
  task_complete: () => [{ type: "spent", over: true }],
  thread_settings_applied: (payload, _off, at) => runsOn(payload.thread_settings ?? {}, at),
  token_count: tokens,
};

export function read({ type, payload, timestamp }, off) {
  if (!payload || typeof payload !== "object") return [];
  const at = time(timestamp);
  if (type === "response_item") return byItem(payload, off, at);
  if (type === "turn_context") return runsOn(payload, at, modeOf(payload));
  return Object.hasOwn(BY_EVENT, payload.type) ? BY_EVENT[payload.type](payload, off, at) : [];
}
