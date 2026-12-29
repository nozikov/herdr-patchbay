import { test } from "node:test";
import assert from "node:assert/strict";
import { resultText } from "../tool-output.js";
import { outputs } from "../agents/codex/output.js";

const HEAD = "Script completed\nWall time 0.4 seconds\nOutput:\n", FAILED = "Script failed\nWall time 0.0 seconds\nOutput:\n";
const words = (text) => ({ type: "input_text", text });
const picture = { type: "input_image", image_url: "data:image/png;base64,AAAA" };
const record = (output) => JSON.stringify({ timestamp: "2026-12-28T10:00:00Z", type: "response_item", payload: { type: "custom_tool_call_output", call_id: "c", output } });
const ran = (output, code = 0) => JSON.stringify({ chunk_id: "175b2c", wall_time_seconds: 0.0004, exit_code: code, original_token_count: 45, output });
const shown = (output) => resultText(record(output), "c", outputs);
const script = (...parts) => shown([words(HEAD), ...parts.map((p) => (typeof p === "string" ? words(p) : p))]);
const out = (text) => ({ key: "tool.out", params: { text } });
const NONE = { key: "tool.none" };

test("a command run by a script shows what it printed, on its own lines, without the wrapper", () => {
  assert.deepEqual(script(ran("/p\nPython 3.14\n")), out("/p\nPython 3.14"));
  assert.deepEqual(script("printed\nby the script"), out("printed\nby the script"));
});

test("a failed command says its exit code first, as Claude Code's does", () => {
  assert.deepEqual(script(ran("no such file\n", 1)), out("Exit code 1\nno such file"));
  assert.deepEqual(script(ran("", 127)), out("Exit code 127"));
});

test("a failed script shows its error, and what it printed before", () => {
  assert.deepEqual(shown([words(FAILED), words("Script error:\nTypeError: x")]), out("Script error:\nTypeError: x"));
  assert.deepEqual(shown([words(FAILED), words("a"), words("Script error:\nb")]).parts, [out("a"), out("Script error:\nb")]);
  assert.deepEqual(shown([words(FAILED)]), out("Script failed"));
});

test("nothing printed is said as for the other agents", () => {
  assert.deepEqual([script(ran("")), script(""), script(), script(picture)], [NONE, NONE, NONE, NONE]);
});

test("each command's output stands apart, a silent one too; only known results are matched to their commands", () => {
  assert.deepEqual(script(ran("a"), ran(""), ran("c", 2)), { parts: [out("a"), NONE, out("Exit code 2\nc")], commands: true });
  assert.deepEqual(script("a", picture, ran("b"), ""), { parts: [out("a"), out("b")], commands: false });
});

test("many outputs in one call: the last block holds the rest", () => {
  const { parts, commands } = script(...Array.from({ length: 10 }, (_, i) => ran(`l${i}`)));
  assert.deepEqual([parts.length, parts.at(-1), commands], [8, out("l7\nl8\nl9"), false]);
});

test("JSON of the command itself, and an unknown wrapper, stay as printed", () => {
  const own = '{"output":"x","exit_code":0}', wrapper = '{"id":7,"done":1,"output":"a\\nb"}', more = JSON.stringify({ ...JSON.parse(ran("x")), extra: 1 });
  assert.deepEqual(script(ran(own)), out(own));
  for (const text of [own, wrapper, more, "{}", "[1]", "null"]) assert.deepEqual(script(text), out(text));
  assert.deepEqual(shown([words(ran("x"))]), out(ran("x")), "a list without the script's head is another tool's");
});

test("a command still running shows what it printed so far", () => {
  assert.deepEqual(script(JSON.stringify({ chunk_id: "a", wall_time_seconds: 10, session_id: 5, original_token_count: 1, output: "going" })), out("going"));
  assert.deepEqual(shown([words("Script running with cell ID 3\nWall time 10.0 seconds\nOutput:\n"), words("so far")]), out("so far"));
});

test("the head Codex puts on a shortened output is not the command's", () => {
  const head = "Warning: truncated output (original token count: 15027)\nTotal output lines: 455\n\n";
  assert.deepEqual(script(`${head}${head}first`), out("first"));
  assert.deepEqual(script(ran(`${head}first\n…90 tokens truncated…`)), out("first\n…90 tokens truncated…"));
});

test("a direct call's output as text: the terminal's head and the shell's head give only the exit code", () => {
  const terminal = (state) => `Chunk ID: 9a\nWall time: 0.05 seconds\n${state}\nOriginal token count: 3\nOutput:\nline\n`;
  assert.deepEqual(shown(terminal("Process exited with code 0")), out("line"));
  assert.deepEqual(shown(terminal("Process exited with code 3")), out("Exit code 3\nline"));
  assert.deepEqual(shown(terminal("Process running with session ID 12")), out("line"));
  assert.deepEqual(shown("Exit code: 1\nWall time: 0.1 seconds\nTotal output lines: 9\nOutput:\nbad"), out("Exit code 1\nbad"));
  assert.deepEqual(shown(JSON.stringify({ output: "old\n", metadata: { exit_code: 1, duration_seconds: 0.1 } })), out("Exit code 1\nold"));
  assert.deepEqual(shown("Plan updated"), out("Plan updated"));
  assert.deepEqual(resultText(record({ content: "ok", success: true }), "c", outputs), out("ok"), "another form goes the common way");
});

test("a line cut anywhere never throws, and a cut output keeps its words up to the cut", () => {
  const line = record([words(HEAD), words(ran("one\n\"two\" \\ é\nthree", 1)), words(ran("four"))]);
  for (let n = 0; n < line.length; n++) resultText(line.slice(0, n), "c", outputs);
  assert.deepEqual(resultText(line.slice(0, line.indexOf("three") + 2), "c", outputs), out("Exit code 1\none\n\"two\" \\ é\nth"));
  const old = record("Chunk ID: 9a\nWall time: 0.05 seconds\nProcess exited with code 0\nOutput:\none\ntwo");
  assert.deepEqual(resultText(old.slice(0, old.indexOf("two") + 1), "c", outputs), out("one\nt"));
});

test("a line of 64 KB is read at once", () => {
  const line = record([words(HEAD), words(ran("\\\"\n".repeat(30000)))]).slice(0, 65536), from = performance.now();
  assert.equal(resultText(line, "c", outputs).key, "tool.outMore");
  assert.ok(performance.now() - from < 200);
});
