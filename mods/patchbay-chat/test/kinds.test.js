import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaults, parseDefaults, current, keptFlags, menuFor, argvFor, rowFor, programFor } from "../agent.js";
import { agentQuiet, agentBox, quitKeys, refusal, startScreen } from "../restart.js";
import { gate } from "../queue.js";
import { opensMenu, commands } from "../slash.js";
import { Conversation } from "../conversation.js";
import { kindOf, adapterFor } from "../agents/index.js";

const screen = (name) => readFileSync(new URL(`./fixtures/screens/${name}.txt`, import.meta.url), "utf8");
const jq = spawnSync("sh", ["-c", "command -v jq"]).status === 0;
const pick = ({ model, effort }) => ({ model, effort });
const tmp = () => mkdtempSync(join(tmpdir(), "pb-kinds-"));

test("defaults: the real scripts read each agent's own settings", async (t) => {
  const home = tmp();
  try {
    mkdirSync(join(home, ".codex")); mkdirSync(join(home, ".claude"));
    writeFileSync(join(home, ".codex", "config.toml"), 'model = "gpt-5.5"\nmodel_reasoning_effort = "low"\n');
    writeFileSync(join(home, ".claude", "settings.json"), JSON.stringify({ model: "sonnet", effortLevel: "high" }));
    const run = (script, k) => spawnSync("sh", ["-c", script, "defaults", k], { encoding: "utf8", env: { ...process.env, HOME: home } });
    assert.deepEqual(pick(await defaults("codex", run)), { model: "gpt-5.5", effort: "low" });
    if (!jq) { t.skip("jq is missing: the claude half is not run"); return; }
    writeFileSync(join(home, ".claude.json"), JSON.stringify({ additionalModelCostsCache: { "claude-sonnet-6": {} } }));
    const { models, ...own } = await defaults("claude", run);
    assert.deepEqual(own, { model: "sonnet", effort: "high", per: {}, envWindow: null, compactWindow: null, modelWindows: {}, autoCompact: true, disable1m: false });
    assert.equal(models.find((m) => m.id === "sonnet").name, "Sonnet 6");
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test("keptFlags: a flag value that names the other agent is a value, not the program", () => {
  assert.deepEqual(keptFlags("claude", ["claude", "--agent", "codex"]), ["--agent", "codex"]);
  assert.deepEqual(keptFlags("codex", ["node", "/x/codex", "--add-dir", "claude"]), ["--add-dir", "claude"]);
});

test("fix of the old at(): a value naming the other agent's path is kept (claude restart)", () => {
  assert.deepEqual(keptFlags("claude", ["node", "/x/cli.js", "--add-dir", "/p/codex", "--verbose"]), ["--add-dir", "/p/codex", "--verbose"]);
});

test("fix of the old at(): a value naming the other agent's path is kept (codex restart)", () => {
  assert.deepEqual(keptFlags("codex", ["/x/codex-aarch64", "--add-dir", "/p/claude", "--search"]), ["--add-dir", "/p/claude", "--search"]);
});

test("unknown kind, same as today: menuFor/argvFor null, rowFor the model, programFor the bare kind", () => {
  assert.equal(menuFor("nosuchagent", {}), null);
  assert.equal(argvFor("nosuchagent", "s1", {}, []), null);
  assert.equal(rowFor("nosuchagent", { model: "m" }), "m");
  assert.equal(programFor("nosuchagent", ["/x/nosuchagent"]), "nosuchagent");
});

test("unknown kind: no defaults (the script is not run), no current, no kept flags", async () => {
  let ran = false;
  assert.deepEqual(await defaults("nosuchagent", async () => { ran = true; return { stdout: "model\tx\n" }; }), {});
  assert.equal(ran, false);
  assert.deepEqual(parseDefaults("nosuchagent", "model\tx\n"), {});
  assert.equal(current("nosuchagent", ["nosuchagent"], {}, {}), null);
  assert.deepEqual(keptFlags("nosuchagent", ["nosuchagent", "--search"]), []);
});

test("screen: Codex's quiet box; Claude only has a readable box; unknown is never quiet", () => {
  assert.equal(agentQuiet("codex", "› Ask Codex to do anything\n"), true);
  assert.equal(agentQuiet("codex", "› fix it\n"), false);
  assert.equal(agentBox("codex", screen("claude-empty")), null);
  assert.deepEqual([agentQuiet("nosuchagent", "x"), agentBox("nosuchagent", "x"), quitKeys("nosuchagent")], [false, null, null]);
  assert.equal(refusal({ status: "idle", termArgv: ["zsh"], fgArgv: ["nosuchagent"], kind: "nosuchagent", session: true }), "notAgent");
});

test("startScreen: only Codex has screens before it starts; Claude and an unknown kind have none", () => {
  assert.equal(startScreen("codex", "Update available! 1 -> 2"), "update");
  assert.equal(startScreen("codex", "  Welcome to Codex\n\n> 1. Sign in with ChatGPT\n     Usage included\n  2. Sign in with Device Code"), "signin");
  assert.equal(startScreen("codex", "• The button says Sign in with ChatGPT"), null);
  assert.equal(startScreen("claude", "Update available"), null);
  assert.equal(startScreen("nosuchagent", "trust this folder"), null);
});

test("gate and slash for an unknown kind, same as today", () => {
  assert.equal(gate({ live: true, fgArgv: ["nosuchagent"], kind: "nosuchagent", screen: null }), "send");
  assert.equal(opensMenu("nosuchagent", "/model"), null);
  assert.equal(opensMenu("codex", "/mo"), "model");
});

test("slash for an unknown kind: nothing offered, nothing scanned", async () => {
  let ran = false;
  assert.deepEqual(await commands("nosuchagent", null, "/r", async () => { ran = true; return { stdout: "x\ty\n" }; }), []);
  assert.equal(ran, false);
});
test("resolve: Claude's path as found; Codex looks id:<x> up, a path passes", async () => {
  const run = async (cmd, args) => ({ stdout: `${cmd}:${args[3]}\n` });
  assert.equal(await adapterFor("claude").resolve("/l/a.jsonl", run), "/l/a.jsonl");
  assert.equal(await adapterFor("codex").resolve("id:s1", run), "python3:s1");
  assert.equal(await adapterFor("codex").resolve("/c/r.jsonl", run), "/c/r.jsonl");
  assert.equal(await adapterFor("codex").resolve("id:s1", async () => null), "");
});

test("FIND claude: the session file names the log; no log yet is pending", () => {
  const home = tmp();
  try {
    const bin = join(home, "bin"); mkdirSync(bin);
    writeFileSync(join(bin, "ps"), "#!/bin/sh\necho \"4242 1\"\n", { mode: 0o755 });
    const find = () => spawnSync("sh", ["-c", adapterFor("claude").find, "chat", "4242"], { encoding: "utf8", env: { ...process.env, HOME: home, PATH: `${bin}:${process.env.PATH}` } }).stdout.trim();
    assert.equal(find(), "");
    const id = "0a1b2c3d-1111-4222-8333-444455556666";
    mkdirSync(join(home, ".claude", "sessions"), { recursive: true });
    writeFileSync(join(home, ".claude", "sessions", "4242.json"), JSON.stringify({ sessionId: id }));
    assert.equal(find(), "pending");
    const log = join(home, ".claude", "projects", "p", `${id}.jsonl`);
    mkdirSync(join(home, ".claude", "projects", "p"), { recursive: true });
    writeFileSync(log, "");
    assert.equal(find(), log);
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test("Conversation: a too-big call (a long record) is a claudeStep for Claude and a plain tool row for Codex", () => {
  const long = (data) => ({ off: 9, kind: "long", data });
  const c = new Conversation("claude"); c.feed([long("Read\x1ffile_path\x1f/a/b/c.js")]);
  assert.equal(c.items[0].steps[0].kind, "read");
  const x = new Conversation("codex"); x.feed([long("apply_patch")]);
  assert.deepEqual(x.items[0].steps[0], { id: "big9", kind: "tool", lines: [{ key: "tool.used", params: { name: "apply_patch" } }], count: 1 });
});

test("kindOf: Herdr's app first, then the foreground's name", () => {
  assert.equal(kindOf("claude-code", null), "claude");
  assert.equal(kindOf(null, "claude"), "claude");
  assert.equal(kindOf("codex", "zsh"), "codex");
  assert.equal(kindOf("opencode", "zsh"), "opencode");
  assert.equal(kindOf(null, "claude-code"), "claude");
  for (const [a, n] of [["constructor", null], [null, null], ["nosuchagent", null]]) assert.equal(kindOf(a, n), null);
});

test("Conversation for an unknown kind reads nothing", () => {
  const recs = [];
  let off = 0;
  for (const line of readFileSync(new URL("./fixtures/claude-turns.jsonl", import.meta.url), "utf8").split("\n")) {
    if (line.trim()) recs.push({ off, kind: "line", data: line });
    off += Buffer.byteLength(line) + 1;
  }
  const c = new Conversation("nosuchagent");
  c.feed(recs);
  assert.deepEqual([c.items.length, c.doing, c.tasks], [0, null, null]);
});

test("daemon: Codex and OpenCode have their own server to talk to; Claude and an unknown kind type into the terminal", () => {
  assert.equal(adapterFor("claude").daemon, null);
  assert.equal(typeof adapterFor("codex").daemon?.args, "function");
  assert.equal(typeof adapterFor("opencode").daemon?.args, "function");
  assert.equal(adapterFor("nosuchagent"), null);
});

test("FIND claude: a child of the terminal's process may be the one that writes, and a newer log in the folder is never taken for its own", () => {
  const home = tmp();
  try {
    const bin = join(home, "bin"); mkdirSync(bin);
    writeFileSync(join(bin, "ps"), "#!/bin/sh\necho \"4343 4300\"; echo \"4300 4242\"; echo \"7 1\"\n", { mode: 0o755 });
    const find = () => spawnSync("sh", ["-c", adapterFor("claude").find, "chat", "4242"], { encoding: "utf8", env: { ...process.env, HOME: home, PATH: `${bin}:${process.env.PATH}` } }).stdout.trim();
    const id = "0a1b2c3d-1111-4222-8333-444455556666";
    mkdirSync(join(home, ".claude", "sessions"), { recursive: true });
    writeFileSync(join(home, ".claude", "sessions", "4343.json"), JSON.stringify({ sessionId: id }));
    mkdirSync(join(home, ".claude", "projects", "p"), { recursive: true });
    writeFileSync(join(home, ".claude", "projects", "p", "ffffffff-0000-4000-8000-000000000000.jsonl"), "");
    assert.equal(find(), "pending");
    const log = join(home, ".claude", "projects", "p", `${id}.jsonl`);
    writeFileSync(log, "");
    assert.equal(find(), log);
  } finally { rmSync(home, { recursive: true, force: true }); }
});
