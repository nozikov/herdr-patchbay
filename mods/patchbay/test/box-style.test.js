import { test } from "node:test";
import assert from "node:assert/strict";
import { isSuggestion, styledRows } from "../lib/box-style.js";
import { boxWords } from "../lib/sleep-rules.js";

const E = "\u001b[", RESET = `${E}0m`, RULE = "─".repeat(60);
const claude = (...lines) => [`${E}!p${E}?2026l${E}H${E}2J${E}3g${E}9G\u001bHPlan is ready.`, "", `${E}38;2;136;136;136m${RULE}${RESET}`, ...lines, `${E}38;2;136;136;136m${RULE}${RESET}`, `  ${E}38;2;153;153;153m? for shortcuts${RESET}${E}9;3H`].join("\r\n");
const asks = (agent, painted) => isSuggestion(painted, (text) => boxWords(agent, text));
const inClaude = (...lines) => asks("claude", claude(...lines));
const SUGGESTED = [
  ["the dark themes", `❯\u00a0${RESET}${E}2mrun the tests${RESET}`],
  ["the light themes", `❯\u00a0${E}38;2;95;95;95mrun the tests${RESET}`],
  ["the light theme of sixteen colours", `❯\u00a0${E}38;5;8mrun the tests${RESET}`],
  ["the light themes, written with colons", `❯\u00a0${E}38:2::95:95:95mrun the tests${RESET}`],
  ["the cursor on its first letter", `❯\u00a0${E}7mr${RESET}${E}2mun the tests${RESET}`],
  ["two lines of it", `❯\u00a0${E}2mrun the tests and then${RESET}`, `  ${E}2mmerge${RESET}`],
];
const DRAFTS = [
  ["plain words", "❯\u00a0run the tests"],
  ["the cursor at the start of a draft", `❯\u00a0${E}7mr${RESET}un the tests`],
  ["one letter under the cursor: it could be either, so it is the owner's", `❯\u00a0${E}7my${RESET}`],
  ["one letter", "❯\u00a0y"],
  ["two lines", "❯\u00a0run the tests", "  and merge"],
  ["two paragraphs with an empty line between", "❯\u00a0run the tests", "", "  and merge"],
  ["a long paste", "❯\u00a0[Pasted text #1 +29 lines]"],
  ["a command with the grey end Claude offers", `❯\u00a0/com${E}2mpact${RESET}`],
  ["a colour nobody has seen", `❯\u00a0${E}38;2;10;20;30mrun the tests${RESET}`],
  ["a coloured ground with a dim-looking number in it", `❯\u00a0${E}48;5;2mrun the tests${RESET}`],
  ["a double underline", `❯\u00a0${E}4:2mrun the tests${RESET}`],
  ["a colour written with colons", `❯\u00a0${E}38:2::10:20:30mrun the tests${RESET}`],
  ["bold", `❯\u00a0${E}1mrun${E}22m the tests`],
];

for (const [name, ...lines] of SUGGESTED) test(`Claude's own suggestion is not the owner's text: ${name}`, () => assert.equal(inClaude(...lines), true));
for (const [name, ...lines] of DRAFTS) test(`the owner's text: ${name}`, () => assert.equal(inClaude(...lines), false));

test("an empty box needs no styles, a screen without a box or without styles tells nothing", () => {
  assert.equal(inClaude("❯\u00a0"), true);
  assert.equal(asks("claude", `${E}0mjust words`), null);
  assert.equal(asks("claude", `${RULE}\n❯ words\n${RULE}`), null, "plain text: nothing is known of its colour");
  for (const nothing of [null, undefined, ""]) assert.equal(asks("claude", nothing), null);
});

test("the same words earlier in the conversation do not answer for the box", () => {
  const painted = claude("❯\u00a0run the tests").replace("Plan is ready.", `❯ ${E}2mrun the tests${RESET}`);
  assert.equal(asks("claude", painted), false);
});

test("letters outside the basic plane and blanks drawn by a cursor jump keep their places", () => {
  assert.equal(inClaude(`❯\u00a0🙂 ${E}2mrun${RESET}`), false);
  assert.equal(styledRows(`a${E}3Cb`).map((row) => row.map(({ sign }) => sign).join(""))[0], "a   b");
  assert.equal(styledRows("\u001b]8;;http://x\u0007link\u001b]8;;\u0007")[0].length, 4);
});
