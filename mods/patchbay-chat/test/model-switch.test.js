import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { switchModel, readPicker, readSwitchQuestion, readOutcome, menuShown } from "../agents/claude/model-switch.js";
import { switchModel as codexSwitch, lastNote } from "../agents/codex/model-switch.js";
import { settingsSaid } from "../agents/claude/local-output.js";
import claude from "../agents/claude/index.js";
import codex from "../agents/codex/index.js";
import { Conversation } from "../conversation.js";

const screen = (name) => readFileSync(new URL(`./fixtures/screens/${name}.txt`, import.meta.url), "utf8");
const RULE = "─".repeat(60), FULL_SCREEN_TOP = "▔".repeat(60);
const CLASSIC_TOP = `${"─".repeat(50)} My session ─\n\n${RULE}`;
const LEVELS = ["low", "medium", "high", "xhigh", "max"];
const LISTED = ["Default (recommended)", "Opus 5.6", "Fable 5.2", "Sonnet 5.6", "Haiku 5.5"];
const OLDER = ["Opus 5.5", "Sonnet 5.5"];

function fakeClaude({ asks = false, draft = "", ignores = [], top = FULL_SCREEN_TOP, title = "Select model", opensAfter = 0, opens = true, cutKeys = [] } = {}) {
  const st = { view: "box", at: 1, open: false, effort: 1, said: "", typed: "", keys: [], sent: [], clock: 0 };
  const rows = () => [...LISTED, "More", ...(st.open ? OLDER : [])];
  const boxed = () => [`❯ /model`, `  ⎿  ${st.said}`, "", RULE, `❯ ${draft}${st.typed}`, RULE, "  Opus 5.6"].join("\n");
  const list = () => [top, `  ${title}`, "", ...rows().map((n, i) => `  ${i === st.at ? "❯" : " "} ${n === "More" ? `${st.open ? "▾" : "▸"}   More models` : `${i + 1}.  ${n}     About it`}`),
    ...(rows()[st.at] === "More" ? ["  ↑/↓ to navigate · enter to expand · esc to cancel"] : [`  ◐ ${LEVELS[st.effort]} effort ←/→ to adjust`, "  ↑/↓ to navigate · s to use this session only · enter to save · esc to cancel"])].join("\n");
  const question = () => [top, "  Switch model?", `  ❯ 1. Yes, switch to ${rows()[st.at]}`, "    2. No, go back", "", "  enter to confirm · esc to cancel"].join("\n");
  const set = () => { st.said = `Set model to ${rows()[st.at]} for this session only`; st.view = "box"; };
  const inList = {
    up: () => { st.at = Math.max(0, st.at - 1); }, down: () => { st.at = Math.min(rows().length - 1, st.at + 1); },
    left: () => { st.effort = Math.max(0, st.effort - 1); }, right: () => { st.effort = Math.min(LEVELS.length - 1, st.effort + 1); },
    s: () => { if (asks) st.view = "question"; else set(); },
    enter: () => { if (rows()[st.at] === "More") st.open = !st.open; else st.said = "saved as your default"; },
    esc: () => { st.view = "box"; st.said = "Kept model"; },
  };
  const inBox = (k) => {
    if (k === "ctrl+c") st.typed = "";
    else if (k !== "enter") st.typed += k;
    else if (opens) { st.sent.push(st.typed); st.typed = ""; st.opensAt = st.clock + opensAfter; }
  };
  const lateMenu = () => { if (st.opensAt !== undefined && st.clock >= st.opensAt) { st.view = "list"; delete st.opensAt; } };
  const press = (k) => {
    lateMenu();
    if (st.view === "box") { inBox(k); return; }
    st.keys.push(k);
    if (ignores.includes(k)) return;
    if (st.view === "list") inList[k]();
    else if (st.view === "question") { if (k === "enter") set(); else st.view = "list"; }
  };
  const io = {
    read: async () => { lateMenu(); return ({ box: boxed, list, question })[st.view](); },
    keys: async (ks) => { ks.forEach(press); if (cutKeys.includes(ks.at(-1))) throw new Error("cut short"); },
    sleep: async (ms) => { st.clock += ms; }, now: () => st.clock,
  };
  return { st, io };
}

test("the recorded model list reads as rows, the lit row, the level and the this-session offer", () => {
  const p = readPicker(screen("claude-model-list"));
  assert.deepEqual(p.rows.map((r) => r.name), [...LISTED, "More models"]);
  assert.deepEqual([p.rows[p.at].name, p.effort, p.sessionOnly], ["Opus 5.6", "low", true]);
  const more = readPicker(screen("claude-model-list-more"));
  assert.equal(more.rows.find((r) => r.fold).fold, "▾");
  assert.ok(more.rows.some((r) => r.name === "Opus 4.6"));
  assert.equal(readPicker(screen("claude-model-list-on-more")).sessionOnly, false);
});

test("Claude's classic drawing, whose menu begins with the same line as the input box, reads as the full-screen one", () => {
  const p = readPicker(screen("claude-classic-model-list"));
  assert.deepEqual([p.rows.map((r) => r.name), p.rows[p.at].name, p.effort, p.sessionOnly], [[...LISTED, "More models"], "Haiku 5.5", "medium", true]);
  assert.equal(readPicker(screen("claude-classic-model-on-more")).sessionOnly, false);
  assert.ok(readPicker(screen("claude-classic-model-more")).rows.some((r) => r.name === "Opus 4.6"));
  assert.equal(readSwitchQuestion(screen("claude-classic-model-question")), "Sonnet 5.6");
  assert.equal(readOutcome(screen("claude-classic-model-switched")), "Sonnet 5.6");
});

test("the menu is known for closing in both drawings, on every view of it and with its top or foot cut off by a low window", () => {
  const shown = (names) => names.map((n) => menuShown(screen(n)));
  assert.deepEqual(shown(["claude-model-list", "claude-model-list-more", "claude-model-list-on-more", "claude-model-question"]), ["list", "list", "list", "question"]);
  assert.deepEqual(shown(["claude-classic-model-list", "claude-classic-model-more", "claude-classic-model-on-more", "claude-classic-model-question"]), ["list", "list", "list", "question"]);
  assert.deepEqual(shown(["claude-classic-model-short", "claude-model-no-foot", "claude-classic-model-no-top"]), ["list", "list", "topless"]);
});

test("the menu is known under a frame not met before", () => {
  for (const [name, classic] of [["list", "list"], ["on-more", "on-more"], ["more", "more"], ["question", "question"]]) {
    assert.equal(menuShown(screen(`claude-classic-model-${classic}`).replace(/─{10,}$/gm, "┏━━━┓")), "topless", name);
  }
});

test("no other screen of Claude is taken for the menu, so nothing is ever pressed in a dialog that is not it", () => {
  const others = readdirSync(new URL("./fixtures/screens/", import.meta.url)).filter((f) => f.startsWith("claude-") && !/^claude-(switch-dialog|(classic-)?model-(?!saved|switched))/.test(f));
  assert.ok(others.length > 15);
  for (const f of others) assert.equal(menuShown(screen(f.replace(".txt", ""))), null, f);
  assert.equal(menuShown(null), null);
});

test("the recorded question names the model; neither it nor the list is taken for the other or for the box", () => {
  assert.equal(readSwitchQuestion(screen("claude-model-question")), "Fable 5.2");
  assert.equal(readPicker(screen("claude-model-question")), null);
  assert.equal(readSwitchQuestion(screen("claude-model-list")), null);
  assert.equal(readPicker(screen("claude-empty")), null);
});

test("a model saved as the default for new sessions is not taken for a switch of this session", () => {
  assert.equal(readOutcome(screen("claude-model-saved")), null);
});

test("Claude switches the model and the level for this session only: s, never Enter in the list, which would save the default for new sessions", async () => {
  const { st, io } = fakeClaude();
  const r = await switchModel(io, { model: "sonnet", name: "Sonnet 5.6", effort: "xhigh" });
  assert.deepEqual(r, { ok: true, meta: { model: "claude-sonnet-5-6", alias: "claude-sonnet-5-6", effort: "xhigh" } });
  assert.deepEqual(st.sent, ["/model"]);
  assert.deepEqual(st.keys, ["down", "down", "right", "right", "s"]);
});

test("in the classic drawing the switch goes the same way, question included", async () => {
  const { st, io } = fakeClaude({ top: CLASSIC_TOP, asks: true });
  assert.equal((await switchModel(io, { model: "haiku", name: "Haiku 5.5", effort: null })).ok, true);
  assert.deepEqual([st.keys, st.view], [["down", "down", "down", "s", "enter"], "box"]);
});

test("a menu that cannot be read is closed all the same, with nothing chosen", async () => {
  const { st, io } = fakeClaude({ top: "┏━━━┓" });
  assert.deepEqual(await switchModel(io, { model: "sonnet", name: "Sonnet 5.6", effort: null }), { ok: false, reason: "notSwitched" });
  assert.deepEqual([st.keys, st.view], [["esc"], "box"]);
});

test("a menu that opens after the wait for it is over is closed when it comes", async () => {
  const { st, io } = fakeClaude({ opensAfter: 9000 });
  assert.equal((await switchModel(io, { model: "sonnet", name: "Sonnet 5.6", effort: null })).ok, false);
  assert.deepEqual([st.keys, st.view], [["esc"], "box"]);
});

test("a command Claude left in its box is taken out, so the next message is not glued to it", async () => {
  const { st, io } = fakeClaude({ opens: false });
  assert.equal((await switchModel(io, { model: "sonnet", name: "Sonnet 5.6", effort: null })).ok, false);
  assert.deepEqual([st.typed, st.view], ["", "box"]);
});

test("keys cut short after they reached Claude still end with the menu closed", async () => {
  for (const cut of ["enter", "down", "s"]) {
    const { st, io } = fakeClaude({ cutKeys: [cut], asks: true });
    await assert.rejects(switchModel(io, { model: "sonnet", name: "Sonnet 5.6", effort: null }), /cut short/);
    assert.equal(st.view, "box", cut);
    assert.doesNotMatch(st.said, /Set model|saved/);
  }
});

test("the question is left with two steps back, as its Esc returns to the list", async () => {
  const { st, io } = fakeClaude({ asks: true, ignores: ["enter"] });
  assert.equal((await switchModel(io, { model: "sonnet", name: "Sonnet 5.6", effort: null })).ok, false);
  assert.deepEqual([st.keys.slice(-2), st.view], [["esc", "esc"], "box"]);
});

test("Claude's question about the re-read history is answered with its own Yes", async () => {
  const { st, io } = fakeClaude({ asks: true });
  assert.equal((await switchModel(io, { model: "f", name: "Fable 5.2", effort: "medium" })).ok, true);
  assert.deepEqual(st.keys, ["down", "s", "enter"]);
});

test("an older model is found under More models", async () => {
  const { st, io } = fakeClaude();
  assert.equal((await switchModel(io, { model: "o", name: "Opus 5.5", effort: null })).ok, true);
  assert.match(st.said, /Opus 5\.5 for this session only/);
});

test("a model Claude does not list, or keys that do not move the list, end with the list closed and nothing chosen", async () => {
  for (const [opts, name] of [[{}, "Opus 9"], [{ ignores: ["down"] }, "Haiku 5.5"], [{ ignores: ["right"] }, "Opus 5.6"]]) {
    const { st, io } = fakeClaude(opts);
    assert.deepEqual(await switchModel(io, { model: "x", name, effort: "max" }), { ok: false, reason: "notSwitched" });
    assert.equal(st.view, "box");
    assert.ok(!st.keys.includes("s"));
  }
});

test("words left in Claude's box keep the command from being typed onto them", async () => {
  const { st, io } = fakeClaude({ draft: "half a thought" });
  assert.deepEqual(await switchModel(io, { model: "sonnet", name: "Sonnet 5.6", effort: null }), { ok: false, reason: "notReady" });
  assert.deepEqual([st.sent, st.keys], [[], []]);
});

function fakeCodex(answer) {
  const st = { notes: "• Model changed to old low for this session only", sent: [], clock: 0 };
  return { st, io: { read: async () => `${st.notes}\n\n› Ask Codex to do anything\n`, startSend: (w) => { st.sent.push(w); if (answer) st.notes += `\n${answer}`; },
    sleep: async (ms) => { st.clock += ms; }, now: () => st.clock } };
}

test("Codex switches with one command and counts only its own confirmation", async () => {
  assert.equal(lastNote(screen("codex-model-switched")).text, "Model changed to gpt-6.2-astra low for this session only");
  const { st, io } = fakeCodex("• Model changed to gpt-new high for this session only");
  assert.deepEqual(await codexSwitch(io, { model: "gpt-new", effort: "high" }), { ok: true, meta: { model: "gpt-new", effort: "high" } });
  assert.deepEqual(st.sent, ["/model gpt-new --reasoning=high"]);
  for (const answer of ["■ Unexpected argument 'high'.", null]) {
    assert.deepEqual(await codexSwitch(fakeCodex(answer).io, { model: "gpt-new", effort: "high" }), { ok: false, reason: "notSwitched" });
  }
});

test("what Claude says about /model and /effort is read from its log's words", () => {
  const out = (s) => settingsSaid(`<local-command-stdout>${s}</local-command-stdout>`);
  assert.deepEqual(out("Set model to `Opus 5.6` for this session only with `medium` effort"), { model: "claude-opus-5-6", alias: "claude-opus-5-6", effort: "medium" });
  assert.deepEqual(out("Set model to `Sonnet 5` and saved as your default for new sessions"), { model: "claude-sonnet-5", alias: "claude-sonnet-5" });
  assert.deepEqual(out("Set effort level to low (saved as your default for new sessions): Quick"), { effort: "low" });
  assert.equal(out("Kept model as `Opus 5.6`"), null);
  assert.equal(settingsSaid("Set model to `Opus 5.6`"), null);
});

test("the log shows the switched model before the next reply, and a session begun on Opus 1M is no longer shown as 1M", () => {
  const conv = new Conversation("claude");
  conv.apply(claude.read({ type: "user", timestamp: "2026-12-22T06:00:00Z", message: { role: "user", content: "<local-command-stdout>Set model to `Opus 5.6` for this session only</local-command-stdout>" } }, 1));
  assert.equal(conv.meta.at, Date.parse("2026-12-22T06:00:00Z"));
  assert.equal(claude.row(claude.current(["--model", "opus[1m]"], conv.meta, {}), {}), "opus");
});

test("Codex's log shows the switched model before the next turn", () => {
  const conv = new Conversation("codex");
  conv.apply(codex.read({ type: "event_msg", timestamp: "2026-12-22T06:00:00Z", payload: { type: "thread_settings_applied", thread_settings: { model: "gpt-new", effort: null, reasoning_effort: "low" } } }, 1));
  assert.deepEqual([conv.meta.model, conv.meta.effort], ["gpt-new", "low"]);
});
