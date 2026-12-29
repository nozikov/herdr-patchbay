import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { adapterFor } from "../agents/index.js";

const claude = adapterFor("claude");
const RULE = "─".repeat(40);
const screen = (inBox, under = ["  ~/x  main | 17:35"]) => ["⏺ ok", RULE, ...inBox, RULE, ...under].join("\n");

test("box: the one line between the last two rules near the bottom, without its ❯; several lines joined", () => {
  assert.equal(claude.box(screen(["❯ fix the tests"])), "fix the tests");
  assert.equal(claude.box(screen(["❯ first line", "  second line"])), "first line\nsecond line");
  assert.equal(claude.box(screen(["❯ "])), "");
});

test("box: Claude's own Try placeholder is an empty box, so a suggestion is never taken for the person's draft", () => {
  assert.equal(claude.box(screen(['❯ Try "refactor main.js"'])), "");
  assert.equal(claude.quiet(screen(['❯ Try "refactor main.js"'])), true);
});

test("box: the placeholder of a session just started, held off its mark by a non-breaking space, is an empty box too", () => {
  const fresh = readFileSync(new URL("./fixtures/screens/claude-placeholder-nbsp.txt", import.meta.url), "utf8");
  assert.match(fresh, /❯\u00a0Try "/);
  assert.equal(claude.quiet(fresh), true);
});

test("box: a menu under the box means something is open (no box), but the list of running agents is footer however long", () => {
  const menu = ["  one", "  two", "  three", "  four", "  five"];
  assert.equal(claude.box(screen(["❯ "], menu)), null);
  const agents = ["  ~/x  main | 17:35", "  • main", ...Array.from({ length: 8 }, (_, i) => `  ○ general-purpose  job ${i}`)];
  assert.equal(claude.box(screen(["❯ "], agents)), "");
});

test("box: a session started with --name shows its name in the top rule, and the box is still read", () => {
  const named = ["⏺ ok", `${"─".repeat(150)} Fix the work light ─`, "❯ ", RULE, "  ~/x  main | 09:07"].join("\n");
  assert.equal(claude.box(named), "");
  const draft = ["⏺ ok", `${"─".repeat(150)} Fix the work light ─`, "❯ hello", RULE, "  ~/x  main | 09:07"].join("\n");
  assert.equal(claude.box(draft), "hello");
});

test("box: a line of text between dashes is not a rule", () => {
  const text = ["⏺ ok", RULE, "❯ ", `${"─".repeat(12)} not a rule here`, "  ~/x"].join("\n");
  assert.equal(claude.box(text), null);
});

test("box: no box to read without two rules or without ❯ in it (a dialog in its place, the screen unread)", () => {
  assert.equal(claude.box("❯ fix"), null);
  assert.equal(claude.box(screen(["  1. Yes", "  2. No"])), null);
  assert.equal(claude.quiet(screen(["  1. Yes"])), false);
});

test("Send now takes the offer Claude shows for a message held until its turn ends: ctrl+enter", () => {
  assert.ok(claude.steer.offer.test("esc to interrupt · ctrl+enter to send now"));
  assert.deepEqual(claude.steer.keys, ["ctrl+enter"]);
});

test("Stop empties the box with one ctrl+c only, since a second one on an empty box arms Claude's exit", () => {
  assert.deepEqual(claude.stopKeys.clear, ["ctrl+c"]);
  assert.ok(Object.isFrozen(claude.stopKeys.clear));
  assert.equal(claude.quit, "/exit");
});
