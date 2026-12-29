import { act, steady } from "./activity.js";
import { blocks, textOf, toolActivity, endsWithThinking } from "./claude-tools.js";

const LAUNCH_TOOLS = new Set(["Agent", "Task"]);
const LAUNCHES_REMEMBERED = 200;
const DEFAULT_STEPS = 8;
const ASYNC = /^\s*Async agent launched/;
const AGENT_ID_IN_TEXT = /agentId: ([\w-]+)/;
const NOTICE = /<task-notification>/;
const tagOf = (xml, name) => new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(xml)?.[1]?.trim() ?? null;

export function subagentLog(sessionLog, agentId) {
  const m = /^(.*)\.jsonl$/.exec(String(sessionLog ?? ""));
  if (!m || typeof agentId !== "string" || !/^[\w-]+$/.test(agentId)) return null;
  return `${m[1]}/subagents/agent-${agentId}.jsonl`;
}

function toolSteps(bs, when, acc) {
  for (const b of bs) {
    if (b?.type !== "tool_use") continue;
    if (b.name === "SubagentHandback") { acc.done = true; continue; }
    const a = toolActivity(b);
    if (a) acc.steps.push({ activity: a, at: when });
  }
}

const newSteps = () => ({ steps: [], done: false, deciding: null });

function stepOf(rec, acc) {
  if (rec?.type !== "assistant" && rec?.type !== "user") return;
  const at = Date.parse(rec.timestamp);
  const when = Number.isFinite(at) ? at : 0;
  const bs = blocks(rec.message?.content);
  if (rec.type === "user") {
    acc.deciding = bs.some((b) => b?.type === "tool_result") ? when : null;
    return;
  }
  acc.deciding = endsWithThinking(bs) ? when : null;
  toolSteps(bs, when, acc);
  if (rec.message?.stop_reason === "end_turn") acc.done = true;
}

export function subagentSteps(text, n = DEFAULT_STEPS) {
  const acc = newSteps();
  for (const line of String(text ?? "").split("\n")) {
    if (!line.trim()) continue;
    let rec;
    try { rec = JSON.parse(line); } catch { continue; }
    stepOf(rec, acc);
  }
  if (!acc.done && acc.deciding !== null) acc.steps.push({ activity: act("thinking"), at: acc.deciding });
  return { steps: acc.steps.slice(-n), done: acc.done };
}

const stringOr = (v) => (typeof v === "string" ? v : "");

function newLaunch(b, at) {
  const i = b.input && typeof b.input === "object" ? b.input : {};
  return { id: String(b.id), name: stringOr(i.description), type: stringOr(i.subagent_type), task: stringOr(i.prompt),
    agentId: null, startedAt: Number.isFinite(at) ? at : 0, background: false, over: false };
}

export function launchBook() {
  const launches = new Map();
  const settleTasks = steady();

  function launch(b, at) {
    if (!LAUNCH_TOOLS.has(b.name) || !b?.id || launches.has(b.id)) return;
    launches.set(b.id, newLaunch(b, at));
    if (launches.size > LAUNCHES_REMEMBERED) launches.delete(launches.keys().next().value);
  }

  function launched(rec) {
    if (!launches.size) return;
    const results = blocks(rec.message?.content).filter((b) => b && b.type === "tool_result" && launches.has(b.tool_use_id));
    for (const b of results) {
      const t = launches.get(b.tool_use_id);
      const made = results.length === 1 ? rec.toolUseResult : null;
      if (made?.isAsync === true || (b.is_error !== true && ASYNC.test(textOf(b.content)))) {
        t.background = true;
        if (typeof made?.agentId === "string") t.agentId = made.agentId;
        else t.agentId ??= AGENT_ID_IN_TEXT.exec(textOf(b.content))?.[1] ?? null;
      } else t.over = true;
    }
  }

  function notice(xml) {
    if (typeof xml !== "string" || !NOTICE.test(xml)) return;
    const id = tagOf(xml, "tool-use-id"), agentId = tagOf(xml, "task-id");
    for (const t of launches.values()) if ((id && t.id === id) || (agentId && t.agentId === agentId)) t.over = true;
  }

  const tasks = () => settleTasks([...launches.values()].filter((t) => t.background && !t.over)
    .map(({ id, name, type, task, agentId, startedAt }) => ({ id, name, type, task, agentId, startedAt })));

  return { launch, launched, notice, tasks };
}
