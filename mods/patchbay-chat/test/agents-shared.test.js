import test from "node:test";
import assert from "node:assert/strict";
import { adapterFor } from "../agents/index.js";
import { cleanWords, tagOf, untagged, askQuestions } from "../agents/words.js";
import { flag, programAt, fields } from "../agents/flags.js";
import { diffOf } from "../agents/diff.js";
import { claudeStep, toolStep, cmdWords, waitWords } from "../agents/steps.js";

const SHARED = ["kind", "name", "program", "defaultsScript", "parseDefaults", "current", "menu", "row", "keptFlags", "argv",
  "quit", "quiet", "box", "startScreen", "steer", "stopKeys", "unwrap", "stopsSilent", "slash", "find", "logOf", "resolve", "bindsConversations",
  "choices", "read", "bigCall", "isPrompt", "questions", "permissions", "daemon", "side", "window", "cleanSlateAt", "switchModel"];
const OWN = { claude: ["tasks", "commandsLeft", "taskLog", "taskTail", "activityOf", "sidePrompt"], codex: ["continues", "forkOf", "outputs"], opencode: ["continues", "forkOf", "sidePrompt"],
  antigravity: ["outputs", "sidePrompt"] };

test("every adapter has the shared surface, a capability it lacks being null, and only its own extras beyond it", () => {
  for (const [kind, own] of Object.entries(OWN)) {
    const a = adapterFor(kind);
    assert.ok(Object.isFrozen(a), kind);
    for (const k of SHARED) assert.ok(k in a && a[k] !== undefined, `${kind}.${k}`);
    assert.deepEqual(Object.keys(a).filter((k) => !SHARED.includes(k)).sort(), [...own].sort(), kind);
  }
  assert.equal(adapterFor("claude").daemon, null);
  assert.equal(adapterFor("codex").box, null);
});

test("a tracker is new on every call, so a rebuilt conversation starts from a clean state", () => {
  const a = adapterFor("claude");
  const one = a.tasks();
  one.feed({ type: "user", isSidechain: false, message: { role: "user", content: "go" } });
  assert.equal(one.state().turn, "running");
  assert.deepEqual(a.tasks().state(), { turn: "unknown", tasks: [] });
});

test("cleanWords: what the CLI injects into a user line (reminders, local commands, a caveat, an interrupt) is not the person's", () => {
  for (const t of ["<system-reminder>be brief</system-reminder>", "<local-command-stdout>x</local-command-stdout>",
    "<bash-input>ls</bash-input>", "<task-notification>x</task-notification>", "Caveat: The messages below were generated",
    "[Request interrupted by user]", "  <command-message>x</command-message>"]) assert.equal(cleanWords(t), null, t);
});

test("cleanWords: a slash command is its name and arguments, as typed", () => {
  assert.deepEqual(cleanWords("<command-name>/model</command-name>\n<command-args> opus </command-args>"), { text: "/model opus" });
  assert.deepEqual(cleanWords("<command-name>/clear</command-name>"), { text: "/clear" });
});

test("cleanWords: reminders, pasted-content marks, Herdr's task notes and its own tags around the words never show", () => {
  assert.deepEqual(cleanWords("fix it\n<system-reminder>r</system-reminder>"), { text: "fix it" });
  assert.deepEqual(cleanWords('<pasted_content id="p1">\nthe paste</pasted_content>'), { text: "the paste" });
  assert.deepEqual(cleanWords('<hc task="t1">a note</hc>\nnext step'), { text: "next step" });
  assert.deepEqual(cleanWords('<herdr-news a="1">news</herdr-news>\n<herdr-github/>\nhello'), { text: "hello" });
});

test("cleanWords: a message another terminal sent with hc send keeps who sent it; an hc wrap without a sender is no message", () => {
  assert.deepEqual(cleanWords('<hc from="t3 name"> please look </hc>'), { text: "please look", from: "t3 name" });
  assert.equal(cleanWords("<hc>x</hc>"), null);
});

test("cleanWords: a message that is one tag from end to end was written by a program, not typed", () => {
  assert.equal(cleanWords("<user-note>x</user-note>"), null);
  assert.deepEqual(cleanWords("<b>bold</b> and more"), { text: "<b>bold</b> and more" });
});

test("Herdr's tag lines (reactions, reply-to, no-reply) are read as tags and never show as words", () => {
  assert.deepEqual(tagOf('  <hc reply-to="u1" no-reply="1"/>  '), { "reply-to": "u1", "no-reply": "1" });
  assert.equal(tagOf("<hc>x</hc>"), null);
  assert.equal(untagged('<hc react="+1"/>\nthanks'), "thanks");
  assert.equal(cleanWords('<hc react="+1"/>'), null);
});

test("askQuestions: at most 4 questions with 9 options each; a question without words is passed by", () => {
  const q = (n) => ({ question: `q${n}`, header: "H", multiSelect: n === 1, options: Array.from({ length: 12 }, (_, i) => ({ label: `o${i}`, description: "d" })) });
  const kept = askQuestions([{ header: "no words" }, ...[1, 2, 3, 4, 5].map(q)]);
  assert.deepEqual(kept.map((x) => [x.text, x.multi, x.options.length]), [["q1", true, 9], ["q2", false, 9], ["q3", false, 9], ["q4", false, 9]]);
  assert.deepEqual(kept[0].options[0], { label: "o0", about: "d", preview: null });
  assert.deepEqual(askQuestions("x"), []);
});

test("flag: --name value, --name=value or a short name; the last one given wins", () => {
  assert.equal(flag(["claude", "--model", "a", "--model=b"], "--model"), "b");
  assert.equal(flag(["codex", "-m", "x"], "--model", "-m"), "x");
  assert.equal(flag(["claude", "--model"], "--model"), null);
});

test("programAt: the program may run under node (node /x/codex, or its .js), so it is found by its base name", () => {
  assert.equal(programAt(["node", "/x/bin/codex", "--search"], "codex"), 1);
  assert.equal(programAt(["/usr/bin/node", "/x/codex.js"], "codex"), 1);
  assert.equal(programAt(["claude"], "claude"), 0);
  assert.equal(programAt(["zsh"], "codex"), -1);
});

test("fields: a defaults script's key<TAB>value lines; a line without a key is passed by, a value keeps its tabs", () => {
  assert.deepEqual(fields("model\topus\nno tab\n\tlost\neffort\thigh\tmore\n"), { model: "opus", effort: "high\tmore" });
  assert.deepEqual(fields(null), {});
});

test("a capped diff keeps at least half the cap for each side that has it, the rest for the other", () => {
  const sizes = (d) => [d.del.length, d.add.length, d.more];
  assert.deepEqual(sizes(diffOf("a\n".repeat(500), "b\n".repeat(500))), [100, 100, 800]);
  assert.deepEqual(sizes(diffOf("a\n".repeat(10), "b\n".repeat(500))), [10, 190, 310]);
  assert.deepEqual(sizes(diffOf("a\n".repeat(500), "b\n".repeat(10))), [190, 10, 310]);
});

test("cmdWords: a command in a few words, the cd in front and what it is piped into left out", () => {
  assert.equal(cmdWords("cd /x && npm test | tail"), "npm test");
  assert.equal(cmdWords("cd /x || exit 1; npm test"), "npm test");
  assert.equal(cmdWords("cd /x | cat"), "cd /x");
  assert.equal(cmdWords("cd /x & sleep 1 && npm test"), "cd /x & sleep 1");
  assert.equal(cmdWords("cd /a; cd b && git status && git diff"), "git status");
});

test("a shell job left in the background does not hold the turn: it says it started and is not waited for", () => {
  const s = claudeStep("Bash", { command: "npm run dev", description: "Start the server", run_in_background: true });
  assert.deepEqual(s.doing, { key: "doing.started", params: { what: "Start the server" } });
  assert.ok(!s.waiting);
  assert.equal(claudeStep("Bash", { command: "sleep 30" }).waiting, true);
});

test("waitWords: a command that only waits says what it waits for, in the call's own words when it has them", () => {
  assert.deepEqual(waitWords("hc wait t3 --idle"), { key: "doing.waitFor", params: { who: "t3" } });
  assert.deepEqual(waitWords("cd x && sleep 30"), { key: "doing.wait" });
  assert.deepEqual(waitWords("sleep 5", "Wait for the build"), { key: "doing.desc", params: { desc: "Wait for the build" } });
  assert.equal(waitWords("npm test"), null);
});

test("toolStep: an MCP tool by its server and tool name, any other tool by its name", () => {
  assert.deepEqual(toolStep("mcp__my_server__get_page").lines, [{ key: "tool.mcp", params: { server: "my_server", tool: "get_page" } }]);
  assert.deepEqual(toolStep("mcp__my_server__get_page").doing, { key: "doing.mcp", params: { server: "my_server", tool: "get page" } });
  assert.deepEqual(toolStep("shell", { description: "List files" }).doing, { key: "doing.desc", params: { desc: "List files" } });
  assert.deepEqual(toolStep("shell").lines, [{ key: "tool.used", params: { name: "shell" } }]);
});
