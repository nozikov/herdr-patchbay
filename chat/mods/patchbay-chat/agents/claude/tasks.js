import { claudeStep, L } from "../steps.js";

const LAUNCH_TOOLS = new Set(["Agent", "Task"]);
const TASKS_KEPT = 200;
const time = (s) => Date.parse(s ?? "") || 0;

const INJECTED_BY_CLI = /^\s*(<(local-command-|system-reminder|bash-|task-notification|user-memory-input|user-prompt-submit-hook|command-message)|Caveat: The messages below)/;

const thinking = () => L("doing.thinking");
const decidingNextStep = thinking;

const blockText = (b) => (b?.type === "text" ? b.text ?? "" : "");
const textOf = (c) => {
  if (typeof c === "string") return c;
  return Array.isArray(c) ? c.map(blockText).join("\n") : "";
};
const tag = (xml, name) => new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(xml)?.[1]?.trim() ?? null;

function readerOf(r) {
  if (!r || typeof r !== "object") return null;
  if (r.isSidechain) return null;
  return r.type === "queue-operation" ? "queue" : "main";
}

function launchOf(b, at) {
  if (b?.type !== "tool_use" || !LAUNCH_TOOLS.has(b.name) || !b.id) return null;
  const i = b.input ?? {};
  return { id: String(b.id), title: String(i.description ?? ""), type: String(i.subagent_type ?? ""), model: i.model ? String(i.model) : null,
    background: i.run_in_background === true, agentId: null, status: "running", startedAt: at || null, endedAt: null, activity: null, gone: false };
}

function personText(r) {
  if (r.isMeta || r.isCompactSummary || r.isVisibleInTranscriptOnly) return null;
  if (r.origin?.kind && r.origin.kind !== "human") return null;
  return textOf(r.message?.content);
}

class Tracker {
  constructor() {
    this.byCall = new Map();
    this.turn = "unknown";
    this.lastAt = 0;
  }

  feed(r) {
    const kind = readerOf(r);
    if (kind === "queue") {
      if (r.operation === "enqueue" && typeof r.content === "string") this.notice(r.content, time(r.timestamp));
      return;
    }
    if (kind !== "main") return;
    const at = time(r.timestamp);
    if (at) this.lastAt = Math.max(this.lastAt, at);
    if (r.type === "assistant") this.assistant(r, at);
    else if (r.type === "user") this.user(r, at);
    else if (r.type === "attachment" && r.attachment?.type === "queued_command") this.queued(r.attachment, at);
  }

  assistant(r, at) {
    if (r.isApiErrorMessage) { this.turn = "ended"; return; }
    const m = r.message ?? {};
    this.turn = m.stop_reason === "end_turn" || m.stop_reason === "stop_sequence" ? "ended" : "running";
    for (const b of Array.isArray(m.content) ? m.content : []) {
      const task = launchOf(b, at);
      if (!task || this.byCall.has(task.id)) continue;
      this.byCall.set(task.id, task);
      if (this.byCall.size > TASKS_KEPT) this.byCall.delete(this.byCall.keys().next().value);
    }
  }

  user(r, at) {
    const content = r.message?.content;
    if (Array.isArray(content) && content.some((b) => b?.type === "tool_result")) return;
    if (r.origin?.kind === "task-notification") { this.turn = "running"; this.notice(textOf(content), at); return; }
    const text = personText(r);
    if (text === null) return;
    if (/^\s*\[Request interrupted/.test(text)) { this.turn = "ended"; return; }
    if (INJECTED_BY_CLI.test(text) || !text.trim()) {
      if (/^\s*<task-notification>/.test(text)) this.notice(text, at);
      return;
    }
    this.person();
  }

  queued(a, at) {
    const prompt = typeof a.prompt === "string" ? a.prompt : textOf(a.prompt);
    if (a.commandMode === "task-notification") { this.notice(prompt, time(a.timestamp) || at); return; }
    if (a.commandMode !== "prompt" || (a.origin?.kind && a.origin.kind !== "human")) return;
    this.person();
  }

  person() {
    this.turn = "running";
    for (const t of this.byCall.values()) if (t.status !== "running") t.gone = true;
  }

  notice(xml, at) {
    if (!/<task-notification>/.test(xml)) return;
    const id = tag(xml, "tool-use-id") ?? tag(xml, "task-id");
    const t = id ? this.byCall.get(id) : null;
    if (!t) return;
    this.turn = "running";
    this.finish(t, tag(xml, "status") === "completed" ? "done" : "failed", at);
  }

  results({ calls, failed, launched }) {
    for (const task of calls.map((id) => this.byCall.get(id)).filter(Boolean)) {
      if (launched) Object.assign(task, { background: true, model: launched.model || task.model, agentId: launched.agent || task.agentId });
      else this.finish(task, failed ? "failed" : "done", 0);
    }
  }

  finish(t, status, at) {
    if (t.status !== "running") return;
    t.status = status;
    t.endedAt = at || this.lastAt || null;
  }

  state() {
    const tasks = [...this.byCall.values()].filter((t) => !t.gone).map(({ gone: _g, ...t }) => ({ ...t }));
    return { turn: this.turn, tasks };
  }
}

function taskLog(sessionLog, task) {
  const m = /^(.*)\.jsonl$/.exec(String(sessionLog ?? ""));
  if (!m || !task?.agentId || !/^[\w-]+$/.test(task.agentId)) return null;
  return `${m[1]}/subagents/agent-${task.agentId}.jsonl`;
}

function activityOf(text) {
  const r = lastRecord(String(text ?? "").split("\n"));
  if (r?.type === "user") return decidingNextStep();
  if (r?.type !== "assistant") return null;
  const blocks = Array.isArray(r.message?.content) ? r.message.content : [];
  return blockActivity(blocks[blocks.length - 1]);
}

function lastRecord(lines) {
  for (let i = lines.length - 1; i >= 0; i--) {
    let r;
    try { r = JSON.parse(lines[i]); } catch { continue; }
    if (r?.type === "user" || r?.type === "assistant") return r;
  }
  return null;
}

function blockActivity(b) {
  if (b?.type === "thinking" || b?.type === "redacted_thinking") return thinking();
  if (b?.type === "tool_use" && b.name !== "SubagentHandback") return claudeStep(String(b.name ?? ""), b.input ?? {})?.doing ?? null;
  return null;
}

const taskTail = String.raw`tail -c 524288 "$1" 2>/dev/null | awk '
substr($0, 1, 13) == "{\"parentUuid\"" {
  h = substr($0, 1, 600)
  if (index(h, "\"role\":\"assistant\"")) {
    if (index($0, "\"type\":\"tool_use\"")) { if (length($0) <= 65536) last = $0 } else any = 1
  } else if (index(h, "\"role\":\"user\"")) any = 1
}
END { if (last != "") print last; else if (any) print "{\"type\":\"user\"}" }'; true`;

export default { tasks: () => new Tracker(), taskLog, taskTail, activityOf };
