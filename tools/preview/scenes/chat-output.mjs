import { both, text as catalog, measuredScene, modImp } from "./kit.mjs";
import { chatView } from "./chat.mjs";

const [{ Conversation }, { resultText }, { adapterFor }] = await Promise.all(["conversation.js", "tool-output.js", "agents/index.js"].map((file) => modImp("patchbay-chat", file)));
const D = catalog("chat-output");
const AGENT = "codex", WIDTH = 760, RECORD_BYTES = 1000;

const HEAD_H = 26, COMMAND_H = 19, PRINTED_H = 16, BLOCK_GAP = 6;

const item = (s, payload) => ({ timestamp: new Date(Date.UTC(2026, 11, 28, 10, 0, s)).toISOString(), type: "response_item", payload });
const asks = item(0, { type: "message", role: "user", content: [{ type: "input_text", text: D.ask }] });
const says = (s, text) => item(s, { type: "message", role: "assistant", content: [{ type: "output_text", text }] });
const words = (text) => ({ type: "input_text", text });
const printed = (output, code = 0) => words(JSON.stringify({ chunk_id: "175b2c", wall_time_seconds: 0.4, exit_code: code, original_token_count: 45, output }));
const runs = (id, s, cmds) => item(s, { type: "custom_tool_call", name: "exec", call_id: id, input: cmds.map((c) => `text(await tools.exec_command({cmd:\`${c}\`}))`).join("\n") });
const gives = (id, s, parts, state = "completed") => item(s, { type: "custom_tool_call_output", call_id: id, output: [words(`Script ${state}\nWall time 0.4 seconds\nOutput:\n`), ...parts] });

const ONE = [asks, says(2, D.look), runs("c1", 3, ["ls src/branches"]), gives("c1", 4, [printed("BranchFeed.js\nBranchList.js\nBranchStore.js\n")]), says(6, D.found)];
const SEVERAL = [asks, says(2, D.look), runs("c1", 3, ["git status --short", "git diff --check", "wc -l src/branches/*.js"]),
  gives("c1", 4, [printed(" M src/branches/BranchStore.js\n?? test/branches.test.js\n"), printed(""), printed("  84 src/branches/BranchFeed.js\n 126 src/branches/BranchList.js\n  97 src/branches/BranchStore.js\n 307 total\n")]), says(6, D.found)];
const FAILED = [asks, says(2, D.look), runs("c1", 3, ["npm test"]), gives("c1", 4, [printed("✖ branches are shown when the feed comes first\n  expected 12, got 0\n1 of 48 tests failed\n", 1)]),
  runs("c2", 5, ["node check.js"]), gives("c2", 6, [words("Script error:\nTypeError: feed.slice is not a function")], "failed"), says(8, D.found)];

const printedLines = (shown) => (shown.parts ?? [shown]).map((p) => String(p.params?.text ?? "").split("\n").length);

function openedHeight(c, x) {
  const blocks = x.steps.flatMap((s) => printedLines(c.results.get(s.id)));
  return HEAD_H + x.steps.flatMap((s) => s.lines).length * COMMAND_H + blocks.reduce((sum, n) => sum + n * PRINTED_H + BLOCK_GAP, 0);
}

function opened(c, log) {
  const recs = log.map((l, i) => ({ off: i * RECORD_BYTES, line: JSON.stringify(l), call: l.payload.type.endsWith("_output") ? l.payload.call_id : null }));
  c.conv = new Conversation(AGENT);
  c.conv.feed(recs.map(({ off, line, call }) => (call ? { off, kind: "result", data: JSON.stringify({ calls: [call] }) } : { off, kind: "line", data: line })));
  for (const x of c.conv.items.filter((i) => i.kind === "tools")) {
    c.opened.add(x.id);
    for (const s of x.steps) c.results.set(s.id, resultText(recs.find((r) => r.off === s.out).line, s.id, adapterFor(AGENT).outputs));
  }
  const guess = c.guess.bind(c);
  c.guess = (x) => (x.kind === "tools" ? openedHeight(c, x) : guess(x));
}

function scene(state, height, log) {
  const draw = measuredScene((tk, dark) => {
    const c = chatView(tk, dark, { answered: true, status: "working", width: WIDTH });
    opened(c, log);
    return c;
  });
  both(`ChatCommandOutput_${state}`, { width: WIDTH, height, bg: (tk) => tk.color.panel, measure: "m0-" },
    (tk, dark) => ({ about: D.about, note: D.notes[state], ...draw(tk, dark) }));
}

scene("one", 440, ONE);
scene("several", 560, SEVERAL);
scene("failed", 560, FAILED);
