import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { kindOf, adapterFor } from "../agents/index.js";
import { argvFor, menuFor, current, keptFlags, rowFor, programFor } from "../agent.js";
import { Conversation } from "../conversation.js";
import { parseDefaults, menu } from "../agents/opencode/config.js";
import { continues, sessionChoices } from "../agents/opencode/sessions.js";
import { threadOf, args, parse } from "../agents/opencode/daemon.js";
import { step } from "../agents/opencode/steps.js";

const oc = adapterFor("opencode");
const lines = readFileSync(new URL("./fixtures/opencode/basic.jsonl", import.meta.url), "utf8").split("\n").filter(Boolean);

test("opencode is a chat kind: Herdr's app and the foreground name both map to it", () => {
  assert.equal(kindOf("opencode", "zsh"), "opencode");
  assert.equal(kindOf(null, "opencode"), "opencode");
  assert.equal(oc.kind, "opencode");
  assert.equal(oc.program, "opencode");
  assert.equal(oc.name, "OpenCode");
  assert.equal(oc.bindsConversations, true);
  assert.equal(oc.side, false);
  assert.equal(oc.window(null), null);
  assert.equal(typeof oc.daemon.args, "function");
});

test("opencode's argv resumes by --session and re-sets the model; an empty catalog gives an empty menu", () => {
  assert.deepEqual(argvFor("opencode", "ses_1", { model: "p/m" }, []), ["opencode", "--model", "p/m", "--session", "ses_1"]);
  assert.deepEqual(argvFor("opencode", "ses_1", {}, ["--auto"]), ["opencode", "--auto", "--session", "ses_1"]);
  assert.deepEqual(menuFor("opencode", {}), { agent: "opencode", name: "OpenCode", models: [] });
  assert.deepEqual(current("opencode", ["opencode", "--model", "p/m"], {}, {}), { agent: "opencode", model: "p/m", alias: null, effort: null });
  assert.deepEqual(current("opencode", ["opencode", "-m", "p/m"], {}, {}), { agent: "opencode", model: "p/m", alias: null, effort: null });
  assert.equal(rowFor("opencode", { model: "p/m" }), "p/m");
  assert.equal(programFor("opencode", ["/x/opencode"]), "/x/opencode");
});

test("keptFlags: a session or model flag is re-set by argv, continue and prompt are dropped, auto survives", () => {
  assert.deepEqual(keptFlags("opencode", ["opencode", "--auto", "--agent", "build"]), ["--auto", "--agent", "build"]);
  assert.deepEqual(keptFlags("opencode", ["opencode", "--model", "m", "--continue", "--prompt", "x"]), []);
  assert.deepEqual(keptFlags("opencode", ["opencode", "--session", "ses_1", "-s", "ses_2"]), []);
});

test("parseDefaults reads the API config and the model list: default model and a provider/model catalog", () => {
  const d = parseDefaults({ config: JSON.stringify({ data: { model: "p/m1" } }), models: "p/m1,p/m2,q/m3" });
  assert.equal(d.model, "p/m1");
  assert.deepEqual(d.models, [
    { id: "p/m1", name: "m1", provider: "p", efforts: [], defaultEffort: null },
    { id: "p/m2", name: "m2", provider: "p", efforts: [], defaultEffort: null },
    { id: "q/m3", name: "m3", provider: "q", efforts: [], defaultEffort: null },
  ]);
  assert.deepEqual(parseDefaults({}).models, []);
  assert.equal(parseDefaults({ config: "not json" }).model, null);
});

test("the model menu lists the catalog, an empty one is empty", () => {
  assert.deepEqual(menu({ models: [{ id: "p/m" }] }, "OpenCode").models, [{ id: "p/m" }]);
  assert.deepEqual(menu({}, "OpenCode").models, []);
});

test("an interleaved API catalog becomes one group per provider with models ordered by name", () => {
  const models = [
    { id: "opencode-go/qwen", name: "Qwen4 Max", provider: "opencode-go", efforts: ["low"] },
    { id: "opencode/flint", name: "Flint 40B Free", provider: "opencode", efforts: [] },
    { id: "opencode-go/claude", name: "Claude Haiku 5.5", provider: "opencode-go", efforts: [] },
    { id: "opencode/deepseek", name: "DeepSeek V4.1 Flash Free", provider: "opencode", efforts: [] },
  ];
  const sorted = menu({ models }, "OpenCode").models;
  assert.deepEqual(sorted.map((m) => m.id), ["opencode/deepseek", "opencode/flint", "opencode-go/claude", "opencode-go/qwen"]);
  assert.deepEqual(sorted[3].efforts, ["low"]);
  assert.equal(models[0].id, "opencode-go/qwen", "preparing a menu never rearranges the source catalog");
});

test("OpenCode's API catalog supplies model names and the model's available effort variants", () => {
  const d = parseDefaults({ catalog: JSON.stringify({ data: [{ id: "qwen4-max", providerID: "opencode-go", name: "Qwen4 Max",
    variants: [{ id: "none" }, { id: "low" }, { id: "high" }, { id: "xhigh" }] }] }) });
  assert.deepEqual(d.models, [{ id: "opencode-go/qwen4-max", name: "Qwen4 Max", provider: "opencode-go",
    efforts: ["none", "low", "high", "xhigh"], defaultEffort: null }]);
  assert.equal(current("opencode", [], { model: "opencode-go/qwen4-max", effort: "low" }, d).effort, "low");
});

test("the persisted current model overrides old replies without adding a chat message", () => {
  const c = new Conversation("opencode");
  c.feedOne({ off: 0, kind: "line", data: JSON.stringify({ type: "message", timestamp: "2026-01-01T00:00:00Z",
    message: { role: "model", model: "opencode-go/qwen4-max", effort: "low" } }) });
  assert.equal(c.meta.model, "opencode-go/qwen4-max");
  assert.equal(c.meta.effort, "low");
  assert.ok(c.meta.at >= Date.now() - 1000);
  assert.equal(c.items.length, 0);
});

test("the chat reads an opencode log: the person's words and the reply, a shell call is a run step, a result closes it", () => {
  const c = new Conversation("opencode");
  let off = 0;
  for (const line of lines) { c.feedOne({ off, kind: "line", data: line }); off += Buffer.byteLength(line) + 1; }
  const kinds = c.items.map((x) => x.kind);
  assert.deepEqual(kinds, ["user", "tools", "agent"]);
  assert.equal(c.items[0].text, "Where is the ISBN table?");
  assert.equal(c.items[1].steps[0].kind, "run");
  assert.equal(c.items[2].text, "The ISBN table is BOOK_EDITIONS.");
  assert.deepEqual([c.meta.model, c.meta.used], ["opencode-go/qwen4-max", 1234]);
});

test("opencode steps map its tool names onto the shared builders: shell runs, edit diffs, an unknown tool stays a tool", () => {
  assert.equal(step("shell", { command: "npm test" }).kind, "run");
  assert.equal(step("read", { path: "/a/b.js" }).kind, "read");
  const e = step("edit", { path: "/a/b.js", oldString: "a", newString: "b" });
  assert.equal(e.kind, "edit");
  assert.deepEqual(e.diff, { del: ["a"], add: ["b"], more: 0 });
  assert.equal(step("mystery", {}).kind, "tool");
});

test("daemon: the thread is the cache file's session id; args validate it; parse reads the go line and the result", () => {
  assert.deepEqual(args("model", { thread: "ses_1", model: "p/m" }), ["model", "ses_1", "p/m"]);
  assert.equal(args("model", { thread: "ses_1", model: "bad" }), null);
  assert.equal(threadOf("/logs/ses_abc123.jsonl"), "ses_abc123");
  assert.equal(threadOf("/logs/rollout-x.jsonl"), null);
  assert.deepEqual(args("status", { thread: "ses_1" }), ["status", "ses_1"]);
  assert.equal(args("status", { thread: "bad" }), null);
  assert.deepEqual(args("turn", { thread: "ses_1", text: "hi" }), ["turn", "ses_1", Buffer.from("hi").toString("base64")]);
  const ok = parse('{"stage":"go"}\n{"ok":true,"open":false,"pending":null,"sent":null}', 0);
  assert.deepEqual([ok.ok, ok.open, ok.pending], [true, false, null]);
  assert.deepEqual(parse("no go line", 0), { ok: false, why: "norun", sent: false });
  assert.deepEqual(parse('{"stage":"go"}\n{"ok":false,"why":"api","sent":false}', 0), { ok: false, why: "api", sent: false });
});

test("continues sees a resume flag; session choices keep only identifiable cache paths", () => {
  assert.equal(continues(["opencode", "--session", "ses_1"]), true);
  assert.equal(continues(["opencode", "-c"]), true);
  assert.equal(continues(["opencode"]), false);
  const row = { id: "ses_1", path: "/logs/ses_1.jsonl", title: "Fix" };
  assert.deepEqual(sessionChoices(JSON.stringify([row, { ...row, path: "/wrong.jsonl" }, { ...row, id: "../bad" }])), [row]);
  assert.deepEqual(sessionChoices("offline"), []);
});

test("slash offers the TUI commands and opens the model and session menus without arguments", () => {
  assert.ok(oc.slash.names.includes("models"));
  assert.ok(oc.slash.names.includes("exit"));
  assert.ok(oc.slash.menus.has("models"));
  assert.ok(oc.slash.menus.has("sessions"));
  assert.equal(oc.quit, "/exit");
});
