import { test } from "node:test";
import assert from "node:assert/strict";
import { uiOf, FALLBACK, chatty, rowOf } from "../lib.js";
import en from "../../patchbay/lib/locales/en.js";
import { tabsUi } from "../../patchbay/lib/tabs.js";
import { tokens } from "../../patchbay/lib/tokens.js";

test("the fallback words are Patchbay's English view.* words; published ones win", () => {
  const keys = Object.keys(en).filter((k) => k.startsWith("view."));
  assert.deepEqual(FALLBACK.text, Object.fromEntries(keys.map((k) => [k.slice(5), en[k]])));
  assert.equal(uiOf(null).text.chat, "Chat");
  const ru = uiOf(tabsUi(tokens(false), false, "ru"));
  assert.equal(ru.text.chat, "Чат");
  assert.equal(ru.color.panel, "#fcfbf7");
  assert.equal(uiOf({ color: { acc: "#000" } }).color.fg, FALLBACK.color.fg);
});

test("Claude Code, Codex and Pi panes have a chat, as the chat reads only their own session logs", () => {
  assert.equal(chatty({ terminal: "t1", app: "claude-code" }), true);
  assert.equal(chatty({ terminal: "t1", app: "pi" }), true);
  assert.equal(chatty({ terminal: "t1", program: { key: "codex" } }), true);
  assert.equal(chatty({ terminal: "t1", program: { key: "pi" } }), true);
  assert.equal(chatty({ terminal: "t1", program: { key: "zsh", shell: true } }), false);
  assert.equal(chatty({ terminal: null, app: "claude-code" }), false);
  assert.equal(chatty(null), false);
});

test("OpenCode's terminal header offers the chat switch by detected app or foreground program", () => {
  assert.equal(chatty({ terminal: "t1", app: "opencode" }), true);
  assert.equal(chatty({ terminal: "t1", app: null, program: { key: "opencode" } }), true);
  assert.equal(chatty({ terminal: null, app: "opencode" }), false);
});

test("Antigravity's terminal header offers the chat switch by detected app or foreground program", () => {
  assert.equal(chatty({ terminal: "t1", app: "antigravity" }), true);
  assert.equal(chatty({ terminal: "t1", app: null, program: { key: "antigravity" } }), true);
});

test("the published row of a pane's terminal, if any", () => {
  const rows = { boot: 1, rows: [{ id: "s1", address: "t1" }] };
  assert.equal(rowOf(rows, "t1").id, "s1");
  assert.equal(rowOf(rows, "t2"), null);
  assert.equal(rowOf(null, "t1"), null);
});

test("uiOf: the fallback palette has the button colour; the published tint comes through", () => {
  assert.equal(uiOf(null).color.btn, FALLBACK.color.btn);
  assert.equal(uiOf({ tint: { wait: "#f7546424" } }).tint.wait, "#f7546424");
  assert.deepEqual(uiOf(null).tint, {});
});

test("uiOf: btn comes from the published palette (its acc when it has no btn), never the dark fallback's", () => {
  const light = { dark: false, color: { acc: "#1f5fd6", fg: "#111111" } };
  assert.equal(uiOf(light).color.btn, "#1f5fd6", "a published palette without btn: its own acc");
  assert.equal(uiOf({ dark: false, color: { acc: "#1f5fd6", btn: "#0a4fc4" } }).color.btn, "#0a4fc4");
  assert.equal(uiOf(null).color.btn, FALLBACK.color.btn, "nothing published: the fallback's btn");
  assert.equal(uiOf({}).color.btn, FALLBACK.color.btn);
});

test("Codex's TUI stays working while background terminals run after its answer, so its header takes the sidebar's session state; a live approval still wins and other agents keep Herdr's status", async () => {
  const { paneStatus } = await import('../lib.js');
  const p = { terminal: 't63', app: 'codex', status: 'working' };
  const pub = (state) => ({ rows: [{ address: 't63', agent: 'codex', state }] });
  assert.equal(paneStatus(p, pub('idle')), 'idle');
  assert.equal(paneStatus(p, pub('seen')), 'idle');
  assert.equal(paneStatus(p, pub('done')), 'done');
  assert.equal(paneStatus(p, pub('working')), 'working');
  assert.equal(paneStatus({ ...p, status: 'blocked' }, pub('idle')), 'blocked');
  assert.equal(paneStatus({ ...p, app: 'claude-code' }, pub('idle')), 'working');
  assert.equal(paneStatus(p, null), 'working');
});

test("a session the sidebar knows to rest though Herdr says working (only a command is left) shows the sidebar's state; the owner's approval still wins", async () => {
  const { paneStatus } = await import('../lib.js');
  const p = { terminal: 't63', app: 'claude-code', status: 'working' };
  const pub = (row) => ({ rows: [{ address: 't63', agent: 'claude', ...row }] });
  assert.equal(paneStatus(p, pub({ state: 'done', rests: true })), 'done');
  assert.equal(paneStatus(p, pub({ state: 'seen', rests: true })), 'idle');
  assert.equal(paneStatus(p, pub({ state: 'done' })), 'working');
  assert.equal(paneStatus({ ...p, status: 'blocked' }, pub({ state: 'done', rests: true })), 'blocked');
});

test("a pane whose agent never told Herdr its status has none of its own, so its header takes the sidebar's session state; without a session row it stays without a status", async () => {
  const { paneStatus } = await import('../lib.js');
  const quiet = { terminal: 't87', app: null, status: null, program: { key: 'claude' } };
  const pub = (state) => ({ rows: [{ address: 't87', agent: 'claude', state }] });
  assert.equal(paneStatus(quiet, pub('working')), 'working');
  assert.equal(paneStatus(quiet, pub('done')), 'done');
  assert.equal(paneStatus(quiet, pub('waiting')), 'blocked');
  assert.equal(paneStatus(quiet, pub('seen')), 'idle');
  assert.equal(paneStatus(quiet, pub('sleeping')), null);
  assert.equal(paneStatus(quiet, { rows: [] }), null);
  assert.equal(paneStatus(quiet, null), null);
});

test("the FALLBACK palette is the dark one, block included", () => {
  assert.deepEqual(FALLBACK.color, tokens(true).color);
});
