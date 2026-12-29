import { CHOICES } from "./daemon.js";

export function fromRequest(rq, words = {}) {
  const choices = (Array.isArray(rq?.choices) ? rq.choices : []).filter((c) => CHOICES.includes(c));
  if (!choices.length || typeof rq.command !== "string" || !rq.command || typeof rq.cwd !== "string") return null;
  return {
    kind: "ask",
    id: `daemon:${rq.thread}:${rq.item}:${String(rq.hash).slice(0, 16)}`,
    text: rq.command,
    questions: [{ text: rq.command, header: words.header ?? null, code: [rq.command, rq.cwd], detail: rq.reason ? [rq.reason] : [], multi: false,
      options: choices.map((c) => ({ label: words[c] ?? c, about: "", choice: c })) }],
    daemon: { thread: rq.thread, request: rq.id, item: rq.item, hash: rq.hash, choices },
  };
}
