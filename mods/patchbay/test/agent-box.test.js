import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { codexBox, opencodeBox } from "../lib/agent-box.js";
import { boxOf } from "../lib/sleep-rules.js";

const RULE = "─".repeat(40);
const codexScreen = (...words) => ["  Local  ⌃x b cycle", RULE, ...words, RULE,
  "  herdr-patchbay · GPT-6.3-Astra xhigh fast · Context 100% left · 0.179.0", "  ← for agents · ? for shortcuts"].join("\n");

test("Codex: the placeholder is an empty box, any words on any line are typed", () => {
  assert.equal(codexBox(codexScreen("› Ask Codex to do anything")), "");
  assert.equal(codexBox(codexScreen("›")), "");
  assert.equal(codexBox(codexScreen("› раз", "  два")), "раз\nдва");
  assert.equal(codexBox(codexScreen("›", "  два")), "два");
});

const herdrScreen = (...words) => ["• готово", "  Worked for 3s • 16:43", "", ...words, "",
  "  herdr-patchbay · GPT-6.3-Astra xhigh fast · Context 96% left · 0.179.0", "  ← for agents · ? for shortcuts"].join("\n");

test("Codex in a Herdr terminal draws its box without rules: the box is the prompt line and the lines under it", () => {
  assert.equal(codexBox(herdrScreen("› Ask Codex to do anything")), "");
  assert.equal(codexBox(herdrScreen("› раз", "  два")), "раз\nдва");
});

test("Codex: a dialog in place of the box is not empty, no box at all is unreadable", () => {
  const trust = ["  Trust this folder? Codex can read, edit, and run files here.", "› 1. Trust and continue", "  2. Back", "  enter continue · esc back"].join("\n");
  assert.equal(codexBox(trust), "1. Trust and continue\n2. Back\nenter continue · esc back");
  assert.equal(codexBox(codexScreen("  Allow command?")), null);
  assert.equal(codexBox(`${codexScreen("›")}\n${"строка\n".repeat(6)}`), null);
});

const BOTTOM = `  ╹${"▀".repeat(60)}`;
const opencodeScreen = (...words) => ["    ┃", "    ┃ ответ агента", "    ┃", "", "     Build · Kimi · 391ms", "",
  "  ┃", ...words.map((w) => (w ? `  ┃  ${w}` : "  ┃")), "  ┃", "  ┃  Build · Kimi K3.1 Pro OpenCode Go", BOTTOM,
  "  /h/p1:main                 shift+tab agents  ctrl+p commands"].join("\n");

test("OpenCode: blank lines or the start placeholder are an empty box, words are typed; the agent line is not words", () => {
  assert.equal(opencodeBox(opencodeScreen("")), "");
  assert.equal(opencodeBox(opencodeScreen('Ask anything… "What is the tech stack of this project?"')), "");
  assert.equal(opencodeBox(opencodeScreen("привет мир")), "привет мир");
  assert.equal(opencodeBox(opencodeScreen("раз", "два")), "раз\nдва");
});

test("OpenCode in a wide terminal: the words of the panel on the right are not the box", () => {
  const WIDE = `  ╹${"▀".repeat(40)}`;
  const beside = (...words) => opencodeScreen(...words).replace(BOTTOM, WIDE).split("\n").map((l) => `${l.padEnd(48)}Todo: fix`).join("\n");
  assert.deepEqual([opencodeBox(beside("")), opencodeBox(beside("раз", "два"))], ["", "раз\nдва"]);
});

test("OpenCode: words past the bottom edge that are not a panel's make the box unreadable, never empty or cut", () => {
  const past = (word, gap) => opencodeScreen("").replace("\n  ┃\n", `\n  ┃${" ".repeat(BOTTOM.length - 3 + gap)}${word}\n`);
  const crossing = opencodeScreen("x".repeat(BOTTOM.length));
  assert.deepEqual([past("draft", 0), past("draft", 1), past("draft", 12), crossing].map(opencodeBox), [null, null, null, null]);
});

test("OpenCode: a transcript block at another indent is not the box; no bottom edge is unreadable", () => {
  assert.equal(opencodeBox(opencodeScreen("")), "");
  assert.equal(opencodeBox("    ┃\n    ┃ ответ\n    ┃"), null);
  assert.equal(opencodeBox(`${opencodeScreen("")}\n${"строка\n".repeat(6)}`), null);
});

test("the sleep check reads the box of Claude, Codex and OpenCode; any other agent stays unreadable", () => {
  assert.deepEqual([boxOf("codex", codexScreen("› Ask Codex to do anything")), boxOf("codex", codexScreen("› не забыть")), boxOf("codex", "пусто")],
    ["empty", "typed", "unreadable"]);
  assert.deepEqual([boxOf("opencode", opencodeScreen("")), boxOf("opencode", opencodeScreen("не забыть")), boxOf("opencode", null)],
    ["empty", "typed", "unreadable"]);
  assert.equal(boxOf("hermes", codexScreen("›")), "unreadable");
});
