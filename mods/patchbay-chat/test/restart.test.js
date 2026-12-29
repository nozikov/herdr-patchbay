import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { refusal, isShell, quitKeys, keysTypable, startScreen, takeRestart, restartInPlace, SHELL_WAIT, BACK_WAIT, agentQuiet, agentBox, shellQuiet } from "../restart.js";

const screen = (name) => readFileSync(new URL(`./fixtures/screens/${name}.txt`, import.meta.url), "utf8");

const ok = { status: "idle", termArgv: ["/bin/zsh", "-l"], fgArgv: ["claude"], kind: "claude", session: "s1", busy: false };

test("refusal: working and blocked are refused with their reason; idle and done go; no status at all is notReady, as Herdr does not know the agent to be free", () => {
  assert.equal(refusal(ok), null);
  assert.equal(refusal({ ...ok, status: "done" }), null);
  assert.equal(refusal({ ...ok, status: "working" }), "working");
  assert.equal(refusal({ ...ok, status: "blocked" }), "blocked");
  assert.equal(refusal({ ...ok, status: null }), "notReady");
});

test("refusal: one restart at a time, a shell to come back to (an agent that is the terminal's own program would end the terminal by quitting), the agent in front, a session to resume", () => {
  assert.equal(refusal({ ...ok, busy: true }), "busy");
  assert.equal(refusal({ ...ok, termArgv: ["claude"] }), "noShell");
  assert.equal(refusal({ ...ok, termArgv: null }), "noShell");
  assert.equal(refusal({ ...ok, fgArgv: ["/bin/zsh", "-l"] }), "notAgent");
  assert.equal(refusal({ ...ok, kind: "gemini" }), "notAgent");
  assert.equal(refusal({ ...ok, session: null }), "noSession");
});

test("isShell: shells by name, login shells' leading dash, full paths", () => {
  for (const s of ["zsh", "/bin/zsh", "-zsh", "bash", "/opt/homebrew/bin/fish", "sh", "nu"]) assert.equal(isShell(s), true, s);
  for (const s of ["claude", "node", "codex", "", null, undefined]) assert.equal(isShell(s), false, String(s));
});

test("quitKeys: /exit for Claude, /quit for Codex, typed key by key; every key one hc keys takes", () => {
  assert.deepEqual(quitKeys("claude"), ["/", "e", "x", "i", "t", "enter"]);
  assert.deepEqual(quitKeys("codex"), ["/", "q", "u", "i", "t", "enter"]);
  assert.equal(quitKeys("gemini"), null);
  assert.equal(keysTypable(quitKeys("claude")), true);
});

test("keysTypable: hc keys refuses \"_\" (and the whole call with it), and a space must be sent as \"space\"", () => {
  assert.equal(keysTypable(["a", "_"]), false);
  assert.equal(keysTypable(["a", " "]), false);
  assert.equal(keysTypable(["a", "space"]), true);
});

test("startScreen codex: its trust and update screens, which the restart never answers", () => {
  assert.equal(startScreen("codex", "  > You are in /x\n  Do you trust the contents of this directory?\n  1. Yes"), "trust");
  assert.equal(startScreen("codex", "Trust this folder?"), "trust");
  assert.equal(startScreen("codex", "✨ Update available! 0.166.0 -> 0.167.0\n 1. Update now"), "update");
  assert.equal(startScreen("codex", "› Ask Codex to do anything"), null);
  assert.equal(startScreen("codex", null), null);
});

test("takeRestart: once, for this copy's agent, not before this copy started, not after LATE", () => {
  const req = { addr: "t1", pick: { model: "sonnet", effort: "low" }, at: 1000 };
  assert.deepEqual(takeRestart(req, 0, "t1", 1500), { seen: 1000, act: true });
  assert.deepEqual(takeRestart(req, 1000, "t1", 1500), { seen: 1000, act: false }, "a request at the marker (seen, or seeded from the shared value when this copy started) is taken again");
  assert.deepEqual(takeRestart(req, 0, "t2", 1500), { seen: 0, act: false }, "another copy's agent's request is not left for it");
  assert.equal(takeRestart({ ...req, taken: true }, 0, "t1", 1500).act, false, "a request taken by another copy is taken again");
  assert.equal(takeRestart(req, 0, "t1", 1000 + 2001).act, false, "a late request is taken");
  assert.equal(takeRestart({ ...req, pick: null }, 0, "t1", 1500).act, false, "a request without a pick is taken");
  assert.equal(takeRestart(null, 5, "t1", 1500).seen, 5);
});

const quietScreens = (t) => (isShell(t?.foreground?.argv?.[0]) ? screen("shell-empty") : screen("claude-empty"));
function scriptedTerminal(getAnswers, { screens = quietScreens, keys = 0, send = 0 } = {}) {
  const calls = [];
  let i = 0, t = 0, last = null;
  const io = {
    calls,
    hc: async (args) => {
      calls.push(args);
      io.callsWaitsStepsInOrder.push(args[0]);
      if (args[0] === "get") {
        const s = getAnswers[Math.min(i++, getAnswers.length - 1)];
        last = s;
        if (s === "reject") throw new Error("hc get failed");
        return { code: 0, stdout: JSON.stringify(s) };
      }
      if (args[0] === "keys") return { code: keys, stdout: "", stderr: keys ? "unknown key" : "" };
      if (args[0] === "send") return { code: send, stdout: "", stderr: send ? "refused" : "" };
      if (args[0] === "read") return { code: 0, stdout: screens(last) };
      return { code: 1 };
    },
    sleep: async (ms) => { io.sleeps.push(ms); io.callsWaitsStepsInOrder.push("sleep"); t += ms; },
    now: () => t,
    steps: [],
    sleeps: [],
    callsWaitsStepsInOrder: [],
  };
  io.step = (s) => { io.steps.push(s); io.callsWaitsStepsInOrder.push(`step:${s}`); };
  return io;
}
const agentT = (extra = {}) => ({ state: "live", argv: ["/bin/zsh", "-l"], status: { app: "claude-code", state: "idle" },
  foreground: { argv: ["claude"], cwd: "/repo", pid: 10 }, ...extra });
const shellT = (cwd = "/repo") => ({ state: "live", argv: ["/bin/zsh", "-l"], status: null, foreground: { argv: ["/bin/zsh", "-l"], cwd, pid: 9 } });
const backT = (state = "idle") => ({ state: "live", argv: ["/bin/zsh", "-l"], status: { app: "claude-code", state },
  foreground: { argv: ["claude", "--model", "sonnet", "--resume", "s1"], cwd: "/repo", pid: 11 } });
const ARGV = ["claude", "--model", "sonnet", "--effort", "low", "--resume", "s1"];

test("restartInPlace: /exit by keys, never Esc, waits for the shell, pastes the command line with hc send --, waits for the agent", async () => {
  const io = scriptedTerminal([agentT(), agentT(), shellT(), backT(null), backT()]);
  const r = await restartInPlace("t1", ARGV, { kind: "claude", ...io });
  assert.equal(r.ok, true);
  assert.deepEqual(io.calls.filter((c) => c[0] === "read").length >= 2, true, "fewer than one read per side");
  const acts = io.calls.filter((c) => c[0] === "keys" || c[0] === "send");
  assert.equal(acts.length, 2, "more went than the quit's keys and the line");
  assert.deepEqual(acts[0], ["keys", "t1", "/", "e", "x", "i", "t", "enter"]);
  assert.deepEqual(acts[1], ["send", "t1", "--", "claude --model sonnet --effort low --resume s1"]);
  assert.deepEqual(io.steps, ["quit", "shell", "typed", "back"]);
  assert.ok(!io.calls.some((c) => c.includes("esc") || c.includes("escape")));
});

test("restartInPlace: the shell elsewhere goes back to the agent's folder first, as a resume looks among that folder's sessions", async () => {
  const io = scriptedTerminal([agentT(), shellT("/home"), backT()]);
  const r = await restartInPlace("t1", ARGV, { kind: "claude", ...io });
  assert.equal(r.ok, true);
  assert.equal(io.calls.find((c) => c[0] === "send")[3], "cd /repo && claude --model sonnet --effort low --resume s1");
});

test("restartInPlace: refuses (before any key) while working or blocked, or with no shell under the agent", async () => {
  for (const [t, why] of [[agentT({ status: { app: "claude-code", state: "working" } }), "working"],
    [agentT({ status: { app: "claude-code", state: "blocked" } }), "blocked"], [agentT({ argv: ["claude"] }), "noShell"]]) {
    const io = scriptedTerminal([t]);
    const r = await restartInPlace("t1", ARGV, { kind: "claude", ...io });
    assert.deepEqual([r.ok, r.reason], [false, why]);
    assert.equal(io.calls.filter((c) => c[0] !== "get").length, 0);
  }
});

test("restartInPlace: a command line that can't be typed is refused before quitting", async () => {
  const io = scriptedTerminal([agentT()]);
  const r = await restartInPlace("t1", ["claude", "--append-system-prompt", "a\nb", "--resume", "s1"], { kind: "claude", ...io });
  assert.deepEqual([r.ok, r.reason], [false, "untypable"]);
  assert.equal(io.calls.filter((c) => c[0] !== "get").length, 0);
});

test("restartInPlace: no shell within SHELL_WAIT: noQuit, and nothing is typed", async () => {
  const io = scriptedTerminal([agentT()]);
  const r = await restartInPlace("t1", ARGV, { kind: "claude", ...io });
  assert.deepEqual([r.ok, r.reason], [false, "noQuit"]);
  assert.ok(io.now() >= SHELL_WAIT);
  assert.equal(io.calls.filter((c) => c[0] === "send").length, 0);
});

test("restartInPlace: the agent never comes back: noStart; hc refusing the keys or the line: failed", async () => {
  const io = scriptedTerminal([agentT(), shellT()]);
  assert.equal((await restartInPlace("t1", ARGV, { kind: "claude", ...io })).reason, "noStart");
  const k = scriptedTerminal([agentT()], { keys: 1 });
  const rk = await restartInPlace("t1", ARGV, { kind: "claude", ...k });
  assert.deepEqual([rk.reason, rk.why], ["failed", "unknown key"]);
  const s = scriptedTerminal([agentT(), shellT()], { send: 1 });
  assert.equal((await restartInPlace("t1", ARGV, { kind: "claude", ...s })).reason, "failed");
});

test("restartInPlace: Codex quits with /quit; its update or trust screen stops the restart unanswered", async () => {
  const cdx = { state: "live", argv: ["/bin/zsh", "-l"], status: { app: "codex", state: "idle" }, foreground: { argv: ["codex"], cwd: "/repo", pid: 10 } };
  const up = { ...cdx, status: null, foreground: { argv: ["node", "/x/codex", "resume", "s1"], cwd: "/repo", pid: 12 } };
  const otherScreen = (t) => (isShell(t?.foreground?.argv?.[0]) ? screen("shell-empty") : "Update available! 0.166.0 -> 0.167.0");
  const io = scriptedTerminal([cdx, shellT(), up], { screens: (t) => (t === cdx ? "› Ask Codex to do anything\n" : otherScreen(t)) });
  const r = await restartInPlace("t1", ["codex", "resume", "s1"], { kind: "codex", ...io });
  assert.deepEqual([r.ok, r.reason, r.screen], [false, "screen", "update"]);
  assert.deepEqual(io.calls.find((c) => c[0] === "keys"), ["keys", "t1", "/", "q", "u", "i", "t", "enter"]);
  assert.equal(io.calls.filter((c) => c[0] === "keys" || c[0] === "send").length, 2, "a key answered the update screen");
});

test("restartInPlace: a gone terminal fails at once", async () => {
  const io = scriptedTerminal([{ state: "finished" }]);
  assert.equal((await restartInPlace("t1", ARGV, { kind: "claude", ...io })).reason, "gone");
});

test("restart only under a POSIX-quoting shell (sh, bash, zsh, dash, ksh); another shell gets its own word, shellUnsupported, not noShell", () => {
  for (const sh of ["/bin/zsh", "-bash", "sh", "/bin/dash", "ksh"]) assert.equal(refusal({ ...ok, termArgv: [sh] }), null, sh);
  for (const sh of ["fish", "/opt/homebrew/bin/nu", "tcsh", "csh", "elvish", "xonsh"]) assert.equal(refusal({ ...ok, termArgv: [sh] }), "shellUnsupported", sh);
});

test("the chat's own send window counts as working", () => {
  assert.equal(refusal({ ...ok, sending: true }), "working");
  assert.equal(refusal({ ...ok, sending: false }), null);
});

test("agentQuiet: the agent's box empty (Claude's, or its placeholder; Codex's prompt, or its hint), no draft the quit would join, no dialog the quit would answer", () => {
  assert.equal(agentQuiet("claude", screen("claude-empty")), true);
  assert.equal(agentQuiet("claude", screen("claude-placeholder")), true);
  assert.equal(agentQuiet("claude", screen("claude-draft")), false);
  assert.equal(agentQuiet("claude", screen("claude-draft-2lines")), false);
  assert.equal(agentQuiet("claude", screen("claude-switch-dialog")), false);
  assert.equal(agentQuiet("claude", ""), false);
  assert.equal(agentQuiet("codex", "› Ask Codex to do anything\n"), true);
  assert.equal(agentQuiet("codex", "›\n"), true);
  assert.equal(agentQuiet("codex", "› fix the\n"), false);
  assert.equal(agentQuiet("codex", "Update available! 0.166.0 -> 0.167.0\n"), false);
});

test("agentQuiet: background agents listed under Claude's box are its footer, not a menu; other lines there still are a menu", () => {
  const rule = "─".repeat(40);
  const box = [rule, "❯ ", rule, "  ~/p  main | ctx", "  ▸▸ auto mode on · ← 3 agents", "", "  • main"];
  const agentsList = ["  ○ general-purpose  Tests", "  ○ general-purpose  Preview", "  ○ Explore  Search"];
  assert.equal(agentQuiet("claude", [...box, ...agentsList].join("\n")), true);
  assert.equal(agentQuiet("claude", [...box, "  /a", "  /b", "  /c", "  /d"].join("\n")), false);
});

test("shellQuiet: the shell's last line is a prompt with nothing typed after it", () => {
  assert.equal(shellQuiet(screen("shell-empty")), true);
  assert.equal(shellQuiet(screen("shell-dollar")), true);
  assert.equal(shellQuiet(screen("shell-typed")), false);
  assert.equal(shellQuiet(""), false);
});

test("a draft or a dialog on Claude's screen: refused before any key, with Open terminal", async () => {
  for (const name of ["claude-draft", "claude-switch-dialog"]) {
    const io = scriptedTerminal([agentT()], { screens: () => screen(name) });
    const r = await restartInPlace("t1", ARGV, { kind: "claude", ...io });
    assert.deepEqual([r.ok, r.reason, r.open], [false, "notReady", true], name);
    assert.equal(io.calls.filter((c) => c[0] === "keys" || c[0] === "send").length, 0, name);
  }
});

test("half-typed text at the shell prompt: nothing is typed, notReady with Open terminal", async () => {
  const io = scriptedTerminal([agentT(), shellT()], { screens: (t) => (isShell(t?.foreground?.argv?.[0]) ? screen("shell-typed") : screen("claude-empty")) });
  const r = await restartInPlace("t1", ARGV, { kind: "claude", ...io });
  assert.deepEqual([r.ok, r.reason, r.open], [false, "notReady", true]);
  assert.equal(io.calls.filter((c) => c[0] === "send").length, 0);
});

test("agentBox: the words in Claude's box; empty or its placeholder is \"\"; a dialog or no screen is null", () => {
  assert.equal(agentBox("claude", screen("claude-empty")), "");
  assert.equal(agentBox("claude", screen("claude-placeholder")), "");
  assert.equal(agentBox("claude", screen("claude-draft")), "half a thought about the");
  assert.equal(agentBox("claude", screen("claude-draft-2lines")), "first line\nsecond line");
  assert.equal(agentBox("claude", screen("claude-switch-dialog")), null);
  assert.equal(agentBox("claude", ""), null);
  assert.equal(agentBox("codex", "› fix the\n"), null);
});

const G = ["get", "t1", "--json"];
const READ_AGENT = ["read", "t1", "--lines", "40"];
const READ_SHELL = ["read", "t1", "--lines", "20"];
const QUIT = ["keys", "t1", "/", "e", "x", "i", "t", "enter"];
const LINE = "claude --model sonnet --effort low --resume s1";
const SEND = ["send", "t1", "--", LINE];
const times = (n, x) => Array.from({ length: n }, () => x);
const UNTIL_THE_LINE = [G, READ_AGENT, QUIT, G, READ_SHELL, SEND];
async function wholeConversation(states, opts, argv = ARGV, kind = "claude") {
  const io = scriptedTerminal(states, opts);
  const r = await restartInPlace("t1", argv, { kind, ...io });
  return { r, calls: io.calls, steps: io.steps, sleeps: io.sleeps };
}

test("phases: gone at the start (finished, an error, no answer, a failed get), before any key", async () => {
  for (const first of [{ state: "finished" }, { state: "live", error: "x" }, null, "reject"]) {
    assert.deepEqual(await wholeConversation([first]), { r: { ok: false, reason: "gone" }, calls: [G], steps: [], sleeps: [] }, JSON.stringify(first));
  }
});

test("phases: a refusal, an untypable line and a busy agent screen stop after the first look", async () => {
  const working = agentT({ status: { app: "claude-code", state: "working" } });
  assert.deepEqual(await wholeConversation([working]), { r: { ok: false, reason: "working" }, calls: [G], steps: [], sleeps: [] });
  assert.deepEqual(await wholeConversation([agentT()], {}, ["claude", "--x", "a\nb"]), { r: { ok: false, reason: "untypable" }, calls: [G], steps: [], sleeps: [] });
  assert.deepEqual(await wholeConversation([agentT()], { screens: () => screen("claude-draft") }),
    { r: { ok: false, reason: "notReady", open: true }, calls: [G, READ_AGENT], steps: [], sleeps: [] });
});

test("phases: hc refusing the quit's keys fails right after them", async () => {
  assert.deepEqual(await wholeConversation([agentT()], { keys: 1 }),
    { r: { ok: false, reason: "failed", why: "unknown key" }, calls: [G, READ_AGENT, QUIT], steps: ["quit"], sleeps: [] });
});

test("phases: no shell in SHELL_WAIT polls every POLL until the time is up; gone while waiting stops at once", async () => {
  const n = Math.ceil(SHELL_WAIT / 120);
  assert.deepEqual(await wholeConversation([agentT()]),
    { r: { ok: false, reason: "noQuit" }, calls: [G, READ_AGENT, QUIT, ...times(n, G)], steps: ["quit"], sleeps: times(n, 120) });
  assert.deepEqual(await wholeConversation([agentT(), { state: "finished" }]),
    { r: { ok: false, reason: "gone" }, calls: [G, READ_AGENT, QUIT, G], steps: ["quit"], sleeps: [120] });
});

test("phases: no answer while waiting for the shell (or an error without a state) is not gone: the wait goes on", async () => {
  const late = await wholeConversation([agentT(), null, "reject", { error: "x" }, shellT(), backT()]);
  assert.equal(late.r.ok, true);
  assert.deepEqual(late.calls.slice(0, 7), [G, READ_AGENT, QUIT, G, G, G, G]);
});

test("phases: a shell prompt that never empties is read every 250 ms (its line editor's moment after the prompt) for 2 s; hc refusing the line fails", async () => {
  const typed = (t) => (isShell(t?.foreground?.argv?.[0]) ? screen("shell-typed") : screen("claude-empty"));
  assert.deepEqual(await wholeConversation([agentT(), shellT()], { screens: typed }),
    { r: { ok: false, reason: "notReady", open: true }, calls: [G, READ_AGENT, QUIT, G, ...times(8, READ_SHELL)], steps: ["quit", "shell"], sleeps: [120, ...times(8, 250)] });
  assert.deepEqual(await wholeConversation([agentT(), shellT()], { send: 1 }),
    { r: { ok: false, reason: "failed", why: "refused" }, calls: [G, READ_AGENT, QUIT, G, READ_SHELL, SEND], steps: ["quit", "shell"], sleeps: [120, 250] });
});

test("phases: waiting for the agent: gone, blocked, never back, and back", async () => {
  assert.deepEqual(await wholeConversation([agentT(), shellT(), { state: "finished" }]),
    { r: { ok: false, reason: "gone" }, calls: [...UNTIL_THE_LINE, G], steps: ["quit", "shell", "typed"], sleeps: [120, 250, 120] });
  assert.deepEqual(await wholeConversation([agentT(), shellT(), backT("blocked")]),
    { r: { ok: false, reason: "screen", screen: "blocked" }, calls: [...UNTIL_THE_LINE, G], steps: ["quit", "shell", "typed"], sleeps: [120, 250, 120] });
  assert.deepEqual(await wholeConversation([agentT(), shellT(), shellT(), null, backT(null), backT()]),
    { r: { ok: true }, calls: [...UNTIL_THE_LINE, G, G, G, G], steps: ["quit", "shell", "typed", "back"], sleeps: [120, 250, 120, 120, 120, 120] });
});

test("phases: Claude has no start screen: a working agent is waited for until BACK_WAIT without reading its screen, then noStart", async () => {
  const n = Math.ceil(BACK_WAIT / 120);
  assert.deepEqual(await wholeConversation([agentT(), shellT(), backT("working")]),
    { r: { ok: false, reason: "noStart" }, calls: [...UNTIL_THE_LINE, ...times(n, G)], steps: ["quit", "shell", "typed"], sleeps: [120, 250, ...times(n, 120)] });
});

test("phases: Codex's screen is read only once it is in front and not working", async () => {
  const cdx = { state: "live", argv: ["/bin/zsh", "-l"], status: { app: "codex", state: "idle" }, foreground: { argv: ["codex"], cwd: "/repo", pid: 10 } };
  const busy = { ...cdx, status: { app: "codex", state: "working" }, foreground: { argv: ["node", "/x/codex", "resume", "s1"], cwd: "/repo", pid: 12 } };
  const up = { ...busy, status: null };
  const otherScreen = (t) => (isShell(t?.foreground?.argv?.[0]) ? screen("shell-empty") : "Update available! 0.166.0 -> 0.167.0");
  const screens = (t) => (t === cdx || t === busy ? "› Ask Codex to do anything\n" : otherScreen(t));
  const got = await wholeConversation([cdx, shellT(), busy, up], { screens }, ["codex", "resume", "s1"], "codex");
  assert.deepEqual(got, { r: { ok: false, reason: "screen", screen: "update" },
    calls: [G, READ_AGENT, ["keys", "t1", "/", "q", "u", "i", "t", "enter"], G, READ_SHELL, ["send", "t1", "--", "codex resume s1"], G, G, READ_AGENT],
    steps: ["quit", "shell", "typed"], sleeps: [120, 250, 120, 120] });
});

test("phases: the agent's own flags (--add-dir with a space) go into the line as they were, pasted, as hc keys cannot type its quotes; cd only to a known other folder", async () => {
  const argv = ["claude", "--add-dir", "/a b", "/c", "--model", "sonnet", "--resume", "s1"];
  const line = "claude --add-dir '/a b' /c --model sonnet --resume s1";
  assert.equal(keysTypable([...line]), false);
  assert.equal(keysTypable(["'"]), false);
  const sent = async (states) => (await wholeConversation(states, {}, argv)).calls.find((c) => c[0] === "send");
  assert.deepEqual(await sent([agentT(), shellT(), backT()]), ["send", "t1", "--", line]);
  assert.deepEqual(await sent([agentT(), shellT("/home"), backT()]), ["send", "t1", "--", `cd /repo && ${line}`]);
  assert.deepEqual(await sent([agentT(), shellT("/home/my dir"), backT()]), ["send", "t1", "--", `cd /repo && ${line}`]);
  const there = agentT({ foreground: { argv: ["claude"], cwd: "/my repo", pid: 10 } });
  assert.deepEqual(await sent([there, shellT("/home"), backT()]), ["send", "t1", "--", `cd '/my repo' && ${line}`]);
  const nowhere = agentT({ foreground: { argv: ["claude"], pid: 10 } });
  assert.deepEqual(await sent([nowhere, shellT("/home"), backT()]), ["send", "t1", "--", line]);
  assert.deepEqual(await sent([agentT(), { ...shellT(), foreground: { argv: ["zsh"], pid: 9 } }, backT()]), ["send", "t1", "--", line]);
});

test("refusal: with two reasons at once, the first in its order wins", () => {
  assert.equal(refusal({ ...ok, busy: true, status: "working" }), "busy");
  assert.equal(refusal({ ...ok, status: "blocked", sending: true }), "working");
  assert.equal(refusal({ ...ok, status: "blocked", termArgv: ["claude"] }), "blocked");
  assert.equal(refusal({ ...ok, status: "starting", kind: "gemini" }), "notReady");
  assert.equal(refusal({ ...ok, kind: "gemini", termArgv: ["claude"] }), "notAgent");
  assert.equal(refusal({ ...ok, termArgv: ["fish"], fgArgv: ["fish"] }), "shellUnsupported");
  assert.equal(refusal({ ...ok, termArgv: ["claude"], session: null }), "noShell");
  assert.equal(refusal({ ...ok, fgArgv: [], session: null }), "notAgent");
  assert.equal(refusal({ ...ok, fgArgv: null }), "notAgent");
  assert.equal(refusal({ ...ok, termArgv: [] }), "noShell");
});

test("phases: each step comes right after the call it reports, and every wait before its look", async () => {
  const trail = async (states, opts) => { const io = scriptedTerminal(states, opts); await restartInPlace("t1", ARGV, { kind: "claude", ...io }); return io.callsWaitsStepsInOrder; };
  assert.deepEqual(await trail([agentT(), shellT(), backT()]), ["get", "read", "step:quit", "keys", "sleep", "get", "step:shell", "sleep", "read", "send", "step:typed",
    "sleep", "get", "step:back"]);
  assert.deepEqual(await trail([agentT()], { keys: 1 }), ["get", "read", "step:quit", "keys"]);
  assert.deepEqual(await trail([agentT(), shellT()], { send: 1 }), ["get", "read", "step:quit", "keys", "sleep", "get", "step:shell", "sleep", "read", "send"]);
});

const silentT = (extra = {}) => agentT({ status: null, reported: false, ...extra });

test("restartInPlace: an agent Herdr has no state for restarts by the state the chat knows, and one that comes back silent is back once its box shows", async () => {
  const io = scriptedTerminal([silentT(), shellT(), silentT()]);
  assert.deepEqual(await restartInPlace("t1", ARGV, { kind: "claude", ...io, silentStatus: () => "idle" }), { ok: true });
  assert.equal(io.calls.filter((c) => c[0] === "send").length, 1);
  assert.ok(io.now() < BACK_WAIT);
});

test("restartInPlace: a silent agent that works, or comes back with a dialog instead of its box, is not taken for ready", async () => {
  const busy = scriptedTerminal([silentT()]);
  assert.equal((await restartInPlace("t1", ARGV, { kind: "claude", ...busy, silentStatus: () => "working" })).reason, "working");
  let typed = false;
  const io = scriptedTerminal([silentT(), shellT(), silentT()], { screens: (t) => (isShell(t?.foreground?.argv?.[0]) ? screen("shell-empty") : screen(typed ? "claude-switch-dialog" : "claude-empty")) });
  const { hc } = io;
  const watched = { ...io, hc: (args) => { typed ||= args[0] === "send"; return hc(args); } };
  assert.equal((await restartInPlace("t1", ARGV, { kind: "claude", ...watched, silentStatus: () => "idle" })).reason, "noStart");
});
