import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { kindOf, adapterFor } from "../agents/index.js";
import { argvFor, menuFor, current, keptFlags, parseDefaults } from "../agent.js";
import { Conversation } from "../conversation.js";
import { resultText } from "../tool-output.js";
import { newest, runLog } from "./log-rows.mjs";
import { gate, sessionOfPath } from "../queue.js";
import { commands, opensMenu } from "../slash.js";
import { stopFlow } from "../stop-run.js";
import { sessionChoices } from "../agents/antigravity/sessions.js";

const agy = adapterFor("antigravity");
const LOG_FILE = fileURLToPath(new URL("./fixtures/antigravity/basic.jsonl", import.meta.url));
const screen = (name) => readFileSync(new URL(`./fixtures/screens/antigravity-${name}.txt`, import.meta.url), "utf8");
const ID = "0a1b2c3d-1111-4222-8333-444455556666";
const LIST = "gemini-4-neon-high\tGemini Neon (High)|gemini-4-neon-low\tGemini Neon (Low)|gemini-pro-orchestrator-neon\tOrchestrator (Neon)|";

async function inHome(work) {
  const home = mkdtempSync(join(tmpdir(), "pb-agy-"));
  try { return await work(home); } finally { rmSync(home, { recursive: true, force: true }); }
}

function withProgram(home, name, body) {
  const bin = join(home, "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  return { ...process.env, HOME: home, PATH: `${bin}:${process.env.PATH}` };
}

function transcriptIn(home, id) {
  const dir = join(home, ".gemini/antigravity-cli/brain", id, ".system_generated/logs");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "transcript_full.jsonl"), "");
  return join(dir, "transcript_full.jsonl");
}

test("antigravity is a chat kind: Herdr's app and the agy program both map to it", () => {
  assert.equal(kindOf("antigravity", "zsh"), "antigravity");
  assert.equal(kindOf(null, "agy"), "antigravity");
  assert.equal(agy.program, "agy");
});

test("the log through the real reader: words, reply, error, steps closed by the results that follow their call", () => {
  const c = new Conversation("antigravity");
  c.feed(newest(LOG_FILE).records);
  assert.deepEqual(c.items.map((x) => (x.note ? "note" : x.kind)), ["user", "note", "tools", "agent", "agent", "user", "tools"]);
  const shown = c.items.filter((x) => !x.note);
  assert.equal(shown[0].text, "Where is the ISBN table?");
  assert.deepEqual(shown[1].steps.map((s) => [s.id, s.kind, s.out > 0]), [["s2", "run", true], ["s3", "read", true]]);
  assert.deepEqual(shown[1].steps[0].lines[0].params, { desc: "Search the docs", cmd: "rg ISBN docs" });
  assert.equal(shown[2].text, "API error (attempt 1): read: operation timed out");
  assert.equal(shown[3].text, "The ISBN table is BOOK_EDITIONS.");
  assert.deepEqual([shown[4].text, shown[4].from, shown[4].images], ["Rename it", "t3 Docs", 1]);
  assert.deepEqual([shown[5].steps[0].diff.del, shown[5].steps[0].diff.add], [["isbn"], ["code"]]);
  assert.equal(c.unanswered().length, 1, "a call without its result is still running");
  assert.deepEqual([c.meta.model, c.meta.effort, c.meta.used], ["gemini-pro-orchestrator", null, 2000]);
});

test("a step's result is shown without the times and the success line Antigravity puts before it", () => {
  const all = newest(LOG_FILE).records;
  const [ok, failed] = all.filter((r) => r.kind === "result");
  const shown = (r) => resultText(runLog("lines", LOG_FILE, r.off).split("\n")[2], JSON.parse(r.data).calls[0], agy.outputs);
  assert.deepEqual(shown(ok), { key: "tool.out", params: { text: "docs/tables.md:7: ISBN" } });
  assert.match(shown(failed).params.text, /^Encountered error/);
  assert.equal(JSON.parse(failed.data).failed, true);
});

test("only the person's record is a prompt", () => {
  const rows = readFileSync(LOG_FILE, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  assert.deepEqual(rows.filter(agy.isPrompt).map((l) => l.step_index), [0, 7]);
});

test("the conversation is the presence lock the process holds; before its log exists it is pending, without a lock there is none", () => inHome((home) => {
  const root = join(home, ".gemini/antigravity-cli");
  const find = (env) => spawnSync("sh", ["-c", agy.find, "chat", "99999999", "/repo"], { encoding: "utf8", env }).stdout.trim();
  const holding = withProgram(home, "lsof", `echo "n${root}/presence"; echo "n${root}/presence/${ID}.lock"`);
  assert.equal(find(holding), "pending");
  const log = transcriptIn(home, ID);
  assert.equal(find(holding), log);
  assert.equal(sessionOfPath(log), ID, "the folder names the conversation, every log has the same file name");
  assert.equal(find(withProgram(home, "lsof", `echo "n${root}/presence"`)), "");
}));

test("the picker lists this folder's own conversations that have a log, newest first, subagents left out", async () => {
  await inHome(async (home) => {
    const ids = [1, 2, 3, 4].map((n) => ID.replace(/^./, String(n)));
    ids.slice(0, 3).forEach((id) => transcriptIn(home, id));
    const fill = `import sqlite3,sys
d=sqlite3.connect(sys.argv[1]); d.execute("CREATE TABLE conversation_summaries (conversation_id, title, workspace_uris, parent_conversation_id, last_modified_time)")
i=sys.argv[2:]
d.executemany("INSERT INTO conversation_summaries VALUES (?,?,?,?,?)", [(i[0],"Old",'["file:///repo"]',"","1"),(i[1],"New",'["file:///repo"]',"","2"),(i[2],"Child",'["file:///repo"]',i[0],"3"),(i[3],"No log",'["file:///repo"]',"","4")])
d.commit()`;
    assert.equal(spawnSync("python3", ["-I", "-c", fill, join(home, ".gemini/antigravity-cli/conversation_summaries.db"), ...ids]).status, 0);
    const run = async (cmd, args) => spawnSync(cmd, args, { encoding: "utf8", env: { ...process.env, HOME: home } });
    assert.deepEqual((await agy.choices("/repo", run)).map((r) => r.title), ["New", "Old"]);
    assert.deepEqual(await agy.choices("/rep", run), []);
    assert.ok(existsSync(join(home, ".gemini")), "the folder is still there when the last list is read");
  });
  assert.deepEqual(sessionChoices("offline"), []);
  assert.deepEqual(sessionChoices(JSON.stringify([{ id: ID, title: "x", path: "/tmp/other.jsonl" }])), []);
});

test("models: a model's levels become one row; the saved choice is found by its shown name, an older name by its id", () => {
  const d = parseDefaults("antigravity", `settings\t{"model":"Gemini Neon (High)"}\nmodels\t${LIST}\n`);
  assert.deepEqual([d.model, d.effort], ["gemini-4-neon", "high"]);
  assert.deepEqual(menuFor("antigravity", d).models.map((m) => [m.id, m.name, m.efforts]),
    [["gemini-4-neon", "Gemini Neon", ["low", "high"]], ["gemini-pro-orchestrator-neon", "Orchestrator (Neon)", []]]);
  const old = parseDefaults("antigravity", 'settings\t{"model":"Gemini 4 Neon (XHigh)"}\n');
  assert.deepEqual([old.model, old.effort, old.models], ["gemini-4-neon", "xhigh", []]);
  assert.deepEqual(parseDefaults("antigravity", ""), { model: null, effort: null, models: [] });
});

test("what runs now: the last reply, then the flags, then the saved choice, a model never paired with another's level", () => {
  const pick = (argv, meta, dflt) => { const c = current("antigravity", argv, meta, dflt); return [c.model, c.effort]; };
  const saved = { model: "gemini-4-neon", effort: "xhigh" };
  assert.deepEqual(pick(["agy", "--model", "gemini-helium-low"], { model: "gemini-pro-orchestrator", effort: null }, saved), ["gemini-pro-orchestrator", null]);
  assert.deepEqual(pick(["agy", "--model", "gemini-helium-low"], {}, saved), ["gemini-helium", "low"]);
  assert.deepEqual(pick(["agy"], {}, saved), ["gemini-4-neon", "xhigh"]);
  assert.deepEqual(pick(["agy"], {}, {}), [null, null]);
});

test("the model list costs a network call, so it is asked for once and kept, and a failure is not repeated at once", () => inHome((home) => {
  const asked = join(home, "asked");
  const defaults = (env) => parseDefaults("antigravity", spawnSync("sh", ["-c", agy.defaultsScript], { encoding: "utf8", env }).stdout);
  const offline = withProgram(home, "agy", `echo x >> "${asked}"`);
  assert.deepEqual([defaults(offline).models, defaults(offline).models], [[], []]);
  assert.equal(readFileSync(asked, "utf8"), "x\n");
  rmSync(join(home, ".local/share/patchbay/antigravity-models.tried"));
  const online = withProgram(home, "agy", `echo x >> "${asked}"; printf 'gemini-helium-low\\tGemini Helium (Low)\\n'`);
  assert.deepEqual([defaults(online), defaults(online)].map((d) => d.models[0].id), ["gemini-helium", "gemini-helium"]);
  assert.equal(readFileSync(asked, "utf8"), "x\nx\n");
  assert.ok(existsSync(join(home, ".local/share/patchbay/antigravity-models.tsv")));
}));

test("a model is switched in the running session; a restart resumes the conversation by its id", async () => {
  const switched = async (pick) => { const sent = []; const { ok, meta } = await agy.switchModel({ send: async (w) => { sent.push(w); } }, pick); return [sent, ok, meta]; };
  assert.deepEqual(await switched({ model: "gemini-4-neon", effort: "low" }), [["/model gemini-4-neon-low"], true, { model: "gemini-4-neon", effort: "low" }]);
  assert.deepEqual((await switched({ model: "gemini-pro-orchestrator", effort: null }))[0], ["/model gemini-pro-orchestrator"]);
  const kept = keptFlags("antigravity", ["agy", "--dangerously-skip-permissions", "--model", "x", "-c", "--add-dir", "/d"]);
  assert.deepEqual(argvFor("antigravity", ID, { model: "gemini-4-neon", effort: "low" }, kept),
    ["agy", "--dangerously-skip-permissions", "--add-dir", "/d", "--model", "gemini-4-neon-low", "--conversation", ID]);
});

test("the input box: empty, a draft, Antigravity's own hint, and none to be seen while a menu is open", () => {
  assert.equal(agy.box(screen("empty")), "");
  assert.equal(agy.box(screen("back")), "второе");
  assert.equal(agy.box(screen("empty").replace(/^>$/m, "> ab\n  cd")), "ab\ncd");
  assert.equal(agy.box(screen("empty").replace(/^>$/m, "> Auto mode: edits & safe commands auto-approved (shift+tab to cycle)")), "");
  for (const text of [screen("picker"), "zsh %", null]) assert.equal(agy.box(text), null);
  const at = (scr) => gate({ live: true, fgArgv: ["agy"], kind: "antigravity", screen: scr });
  assert.deepEqual([at(screen("empty")), at(screen("picker"))], ["send", "hold"]);
});

test("send now is offered only while Antigravity holds a queued message", () => {
  assert.match(screen("queued"), agy.steer.offer);
  assert.doesNotMatch(screen("empty"), agy.steer.offer);
});

test("stop: the queued words Antigravity puts back into its box are taken out of it", async () => {
  const reads = [screen("queued"), screen("back"), screen("empty")];
  const keys = [];
  const io = { status: () => "working", front: async () => true, read: async () => reads.shift(), wait: async () => {},
    interrupt: async () => ({ code: 0 }), keys: async (list) => { keys.push(list); } };
  assert.deepEqual(await stopFlow(io, agy, { busy: "working" }), { pressed: true, taken: "второе", kept: false, failed: false });
  assert.deepEqual(keys, [["ctrl+u"]]);
});

test("slash: a bare /model opens its menu, one with a model does not; the person's skills are commands", async () => {
  assert.equal(opensMenu("antigravity", "/model"), "model");
  assert.equal(opensMenu("antigravity", "/model gemini-helium-low"), null);
  await inHome(async (home) => {
    mkdirSync(join(home, ".agents/skills/herdr"), { recursive: true });
    writeFileSync(join(home, ".agents/skills/herdr/SKILL.md"), "---\nname: herdr\ndescription: >\n  Drive Herdr\n---\n");
    const run = async (script, cwd) => spawnSync("sh", ["-c", script, "scan", cwd], { encoding: "utf8", env: { ...process.env, HOME: home } });
    assert.deepEqual((await commands("antigravity", null, join(home, "none"), run)).at(-1), { name: "herdr", about: "Drive Herdr" });
  });
});
