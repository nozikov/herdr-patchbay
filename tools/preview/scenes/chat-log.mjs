import { ago, ROOT, text } from "./kit.mjs";

const TX = text("chat-log");
const CONVERSATION_STARTED_MINUTES_AGO = 7;
export const T0 = ago(CONVERSATION_STARTED_MINUTES_AGO);
export const at = (s) => new Date(T0 + s * 1000).toISOString();
const TOOL_USE = "tool_use", END_TURN = "end_turn", TEXT = "text", JSONL = "line";
const SIDEBAR_JS = `${ROOT}/mods/patchbay/ui/sidebar.js`, UI_DIR = `${ROOT}/mods/patchbay/ui`;
const NPM_TEST = { command: "npm test", description: "Run the tests" };
const GENERAL = "general-purpose";
export const asst = (id, s, content, stop = TOOL_USE, out = 400) => ({ type: "assistant", uuid: `${id}-${s}`, timestamp: at(s),
  message: { id, type: "message", role: "assistant", model: "claude-opus-5-5", content, stop_reason: stop,
    usage: { input_tokens: 6, cache_creation_input_tokens: 2000, cache_read_input_tokens: 40000, output_tokens: out } } });
export const user = (s, content, extra = {}) => ({ type: "user", uuid: `u-${s}`, timestamp: at(s), message: { role: "user", content }, ...extra });
const result = (s, id, said = "ok", extra = {}) => user(s, [{ type: "tool_result", tool_use_id: id, content: said }], extra);
const LONG = Array.from({ length: 14 }, (_, i) => TX.longLine.replaceAll("{n}", String(i + 1))).join("\n");
const tool = (id, s, tu, name, input) => asst(id, s, [{ type: TOOL_USE, id: tu, name, input }]);
const say = (id, s, said, out) => asst(id, s, [{ type: TEXT, text: said }], END_TURN, out);
function pushWorkingCalls(L) {
  const calls = [["Read", { file_path: SIDEBAR_JS }], ["Grep", { pattern: "chevron", path: UI_DIR }],
    ["Edit", { file_path: `${ROOT}/mods/patchbay/ui/kit.js`, old_string: "a", new_string: "b" }], ["Read", { file_path: `${ROOT}/mods/patchbay/lib/tree.js` }],
    ["Bash", NPM_TEST]];
  calls.forEach(([name, input], i) => {
    L.push(tool("m4", 410 + i * 4, `lv${i}`, name, input));
    if (i < calls.length - 1) L.push(result(412 + i * 4, `lv${i}`));
  });
}
export function chatLog({ answered = false, live = false, over = null } = {}) {
  const L = [
    user(0, TX.ask),
    tool("m1", 4, "tu1", "Read", { file_path: SIDEBAR_JS }),
    result(5, "tu1"),
    tool("m1", 6, "tu2", "Grep", { pattern: "pl\\(20\\)", path: UI_DIR }),
    result(7, "tu2"),
    tool("m1", 9, "tu3", "Edit", { file_path: SIDEBAR_JS, old_string: "a", new_string: "b" }),
    result(10, "tu3"),
    say("m1", 40, TX.grid, 820),
    user(120, TX.more),
    say("m2", 150, `${TX.allLines}\n\n${LONG}`, 1200),
    user(300, TX.chevron),
    tool("m3", 304, "tu4", "Bash", NPM_TEST),
    result(330, "tu4"),
    tool("m3", 340, "ask1", "AskUserQuestion", { questions: [{ question: TX.question,
      options: TX.options.map((label) => ({ label })) }] }),
  ];
  if (answered) L.push(result(400, "ask1", "answered", { toolUseResult: { questions: [{ question: "x" }], answers: { x: TX.answer } } }));
  if (live) pushWorkingCalls(L);
  if (over) L.push(say("m5", 420, over, 300));
  return L.map((l, i) => ({ off: i * 1000, kind: JSONL, data: JSON.stringify(l) }));
}
const launch = (s, id, description, subagent_type, input = {}) => tool(`ms${id}`, s, id, "Agent", { description, subagent_type, ...input });
function subagentRecords() {
  let off = 100000;
  return { J: (o) => ({ off: off += 1000, kind: JSONL, data: JSON.stringify(o) }), launched: (id, model) => ({ off: off += 1000, kind: "result", data: JSON.stringify({ calls: [id], launched: { model } }) }) };
}
function awaitedSubagentLog() {
  const { J } = subagentRecords();
  return [J(user(402, TX.fg.ask)), J(launch(404, "tuF", TX.fg.task, GENERAL, { model: "opus" }))];
}
function backgroundSubagentsLog() {
  const { J, launched } = subagentRecords();
  return [J(user(402, TX.bg.ask)),
    J(launch(341, "tuS1", "Remove Agents sidebar view", GENERAL)), launched("tuS1", "claude-sonnet-5-5"),
    J(launch(378, "tuS2", TX.bg.check, "Explore")), launched("tuS2", "claude-haiku-5-5"),
    J(launch(160, "tuS3", "Build offscreen UI preview", GENERAL)), launched("tuS3", "claude-sonnet-5-5"),
    J({ type: "attachment", uuid: "n3", timestamp: at(405), attachment: { type: "queued_command", commandMode: "task-notification", timestamp: at(405),
      prompt: "<task-notification>\n<task-id>x</task-id>\n<tool-use-id>tuS3</tool-use-id>\n<status>completed</status>\n</task-notification>" } }),
    J(say("mend", 406, TX.bg.end, 300))];
}
export function subLog(kind) {
  if (!kind) return [];
  return kind === "fg" ? awaitedSubagentLog() : backgroundSubagentsLog();
}
export function sideLog(withOwnExchanges) {
  const parent = chatLog({ answered: true });
  if (!withOwnExchanges) return parent;
  const L = [user(402, TX.side.why), say("s1", 408, TX.side.reply, 300), user(412, TX.side.save), say("s2", 416, TX.side.saved, 60)];
  return [...parent, ...L.map((l, i) => ({ off: 50000 + i * 1000, kind: JSONL, data: JSON.stringify(l) }))];
}
