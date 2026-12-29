import { time, cleanWords, joined, listOf, textsIn, countOf } from "./words.js";

function personWords(content) {
  if (typeof content === "string") return cleanWords(content);
  if (!Array.isArray(content) || countOf(content, "toolResult")) return null;
  const said = textsIn(content).map(cleanWords).filter(Boolean), images = countOf(content, "image");
  return said.length || images ? { text: joined(said.map((s) => s.text)), images } : null;
}

const trimmed = (content, type, key) => joined(listOf(content).filter((b) => b?.type === type && typeof b[key] === "string").map((b) => b[key].trim()));

export function messageLog(stepFor) {
  const callOf = (block, off) => ({ type: "call", id: String(block.id), off, step: stepFor(String(block.name ?? ""), block.arguments ?? {}) });

  const byRole = {
    user({ content }, off, at) {
      const said = personWords(content);
      return said ? [{ type: "person", id: `u${off}`, ...said, at }] : [];
    },
    assistant({ content, model, effort, usage }, off, at) {
      const named = typeof model === "string" && model !== "";
      return [
        { type: "spent", at },
        { type: "note", id: `n${off}`, text: trimmed(content, "thinking", "thinking"), at },
        { type: "reply", id: `a${off}`, text: trimmed(content, "text", "text"), at },
        { type: "model", patch: { ...(named ? { model, effort: effort ?? null, at } : {}), ...(Number.isFinite(usage?.totalTokens) ? { used: usage.totalTokens } : {}) } },
        ...listOf(content).filter((b) => b?.type === "toolCall").map((block) => callOf(block, off)),
      ];
    },
    toolResult: ({ toolCallId, content }, off) => [{ type: "result", id: String(toolCallId ?? ""), off, pictures: countOf(content, "image") }],
  };

  return {
    isPrompt: (line) => line?.type === "message" && line.message?.role === "user" && personWords(line.message.content) !== null,
    read({ message, timestamp }, off) {
      return Object.hasOwn(byRole, message?.role ?? "") ? byRole[message.role](message, off, time(timestamp)) : [];
    },
  };
}
