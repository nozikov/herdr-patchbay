import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { adapterFor } from "../agents/index.js";

const FIX = new URL("./fixtures/", import.meta.url);
const screen = (name) => readFileSync(new URL(`screens/${name}.txt`, FIX), "utf8");
const permit = (name) => screen(`claude-permit-${name}`);
const ad = adapterFor("claude");
const { read, requestOf, callsOf, key } = ad.permissions;
const calls = readFileSync(new URL("claude-permits.jsonl", FIX), "utf8").trim().split("\n").flatMap(callsOf);
const callWith = (part) => calls.find((c) => JSON.stringify(c.input).includes(part));
const request = (text, pending = []) => requestOf(read(text), pending);
const AUTO = "Yes, and switch to auto mode · auto mode handles these prompts for you";
const EDITS = "Yes, and switch to accept edits (auto-approve file edits and common file commands) for this session (shift+tab)";
const LONG = callWith("line 70").input.command;
const DEADLINE = " ⚠ Claude Code will automatically block this request in 1:36, to avoid holding up an unattended session";
const withDeadline = (text) => text.replace("\n Do you want", `\n │ Claude Code can't be sure it read this command the way the shell will.\n${DEADLINE}\n\n Do you want`);

test("a command is read with its lines, the agent's own options in their order, and what they allow in full", () => {
  const d = read(permit("bash"));
  assert.deepEqual([d.title, d.about, d.code, d.whole], ["Bash command", ["Write 6*7 output to /tmp/pb-perm-note.txt"], ['python3 -c "print(6*7)" > /tmp/pb-perm-note.txt'], true]);
  assert.deepEqual(d.options, ["Yes", "Yes, and always allow access to /tmp from this project", AUTO, "No"]);
  assert.equal(d.question, "Do you want to proceed?");
  assert.equal(d.left, null);
  assert.deepEqual(read(permit("lines")).why, ["A for or select loop in this command can't be checked before it runs"]);
  assert.deepEqual(read(permit("lines")).code, ["for i in 1 2 3; do", '  python3 -c "print($i)"', "done > /tmp/pb-perm-note.txt"]);
});

test("a file's edit and a new file, a page, a tool of a server: each is read from its real screen", () => {
  assert.deepEqual(read(permit("edit")).code, ["1  one", "2 -two", "2 +deux", "3  three", "4  four"]);
  assert.deepEqual([read(permit("edit")).title, read(permit("edit")).about], ["Edit file", ["list.txt"]]);
  assert.deepEqual(read(permit("write")).options, ["Yes", EDITS, "No"]);
  assert.equal(read(permit("fetch")).question, "Do you want to allow Claude to fetch this content?");
  assert.equal(read(permit("fetch")).options[2], "No, and tell Claude what to do differently");
  assert.deepEqual(read(permit("mcp")).code, ['title: "shopping"', 'text: "milk and bread"']);
  assert.deepEqual(read(permit("mcp")).why, ["About the notes — Add Note Tool:", "Adds a note to a list in memory."]);
  assert.equal(read(screen("claude-permission")).title, "Create file");
});

test("an option the narrow window wrapped is one option again", () => {
  assert.deepEqual(read(permit("edit-narrow")).options, ["Yes", EDITS, "No"]);
  assert.equal(read(permit("long-narrow")).options[2], AUTO);
});

test("the time left before the agent refuses by itself is told apart from its reasons", () => {
  const d = read(withDeadline(permit("bash")));
  assert.equal(d.left, "1:36");
  assert.deepEqual(d.why, ["Claude Code can't be sure it read this command the way the shell will."]);
  assert.equal(read(permit("bash").replace("\n Do you want", `\n │${DEADLINE}\n\n Do you want`)).left, null, "a server's own words are not the agent's clock");
});

test("the session's name on the line under the dialog, as a named session has it, changes nothing", () => {
  assert.deepEqual(read(`${permit("bash").trimEnd()}\n────────────────────────── Pictures ─\n\n`), read(permit("bash")));
});

test("anything that is not a permission dialog at the very end of the screen is not read", () => {
  for (const name of ["claude-empty", "claude-ask-single", "claude-ask-multi", "claude-ask-review", "claude-model-list", "claude-model-question", "claude-switch-dialog", "claude-draft", "shell-empty"]) {
    assert.equal(read(screen(name)), null, name);
  }
  const text = permit("bash");
  assert.equal(read(`${text}\n❯ `), null, "the dialog is history already");
  assert.equal(read(text.replace("   4. No", "   4. Maybe")), null);
  assert.equal(read(text.replace("   3. Yes", "   7. Yes")), null);
  assert.equal(read(text.replace(" ❯ 1.", "   1.")), null);
  assert.equal(read(text.replace(/ tab to amend.*/, "")), null);
  assert.equal(read(null), null);
});

test("a command the screen shows in part is taken whole from the log, only when the part seen is its end", () => {
  for (const name of ["long-low", "long-narrow", "long-wide", "long-redraw"]) {
    const r = request(permit(name), calls);
    assert.equal(r.complete, true, name);
    assert.equal(r.code, LONG, name);
  }
  assert.equal(read(permit("long-low")).whole, false);
});

test("a command shown in part and not found in the log is not complete", () => {
  for (const pending of [[], [callWith("6*7")], [{ ...callWith("line 70"), input: { command: `${LONG}\nrm -rf x` } }]]) {
    assert.equal(request(permit("long-low"), pending).complete, false);
  }
  const twin = { ...callWith("line 70"), id: "other", input: { command: `rm -rf x\n${LONG}` } };
  assert.equal(request(permit("long-low"), [callWith("line 70"), twin]).complete, false, "two commands end alike");
  const few = permit("long-low").replace(/(?: │ .*\n)+( │ .*line 70.*\n)/, "$1").replace(/python3 -c "print\('line 70 of the long note'\)" >> /, "");
  assert.equal(request(few, calls).complete, false, "too little is seen to tell whose end it is");
});

test("a whole dialog is what the terminal says, with or without the log: a helper's request is not in this log", () => {
  const r = request(permit("fetch"), calls);
  assert.equal(r.complete, true);
  assert.equal(r.code, "url: https://example.com/\nprompt: What is the exact text inside the <title> tag of this page? Reply with just the title text.");
  assert.equal(request(permit("bash"), [callWith("print($i)")]).code, 'python3 -c "print(6*7)" > /tmp/pb-perm-note.txt');
});

test("a line the window broke in two is one line again when the log knows the command", () => {
  const narrow = permit("bash").replace('python3 -c "print(6*7)" > /tmp', '│ python3 -c "print(6*7)" >\n │  /tmp');
  assert.equal(request(narrow, calls).code, 'python3 -c "print(6*7)" > /tmp/pb-perm-note.txt');
});

test("lines the agent itself left out make the request incomplete", () => {
  assert.equal(request(permit("write").replace("  2 beta", "  … +12 lines"), []).complete, false);
});

test("two requests are the same only when the command, the options and the kind are; the clock does not count", () => {
  const same = request(withDeadline(permit("bash"))), later = request(withDeadline(permit("bash")).replace("1:36", "0:59"));
  assert.equal(same.key, later.key);
  assert.notEqual(request(permit("bash")).key, request(permit("pair")).key);
  assert.notEqual(request(permit("bash")).key, request(permit("bash").replace("access to /tmp", "access to /")).key);
  assert.equal(request(permit("bash"), calls).key, request(permit("bash"), calls).key);
});

test("a space is part of a command: rm a b is neither shown as, nor taken for, rm ab", () => {
  const shown = (command) => permit("bash").replace('python3 -c "print(6*7)" > /tmp/pb-perm-note.txt\n╌', `${command}\n╌`);
  const logged = (command) => [{ id: "x", name: "Bash", input: { command } }];
  assert.equal(request(shown("rm a b"), logged("rm ab")).code, "rm a b");
  assert.equal(request(shown("rm ab"), logged("rm a b")).code, "rm ab");
  assert.notEqual(request(shown("rm a b")).key, request(shown("rm ab")).key);
  assert.notEqual(request(shown("rm a b"), logged("rm a b")).key, request(shown("rm ab"), logged("rm ab")).key);
  const spaced = LONG.replace("line 69 of", "line 69of");
  assert.equal(request(permit("long-low"), logged(spaced)).complete, false);
});

test("two short lines on the screen are not one word of the log, a word longer than the window is", () => {
  const cut = (a, b) => permit("edit-narrow").replace("Edit file", "Bash command").replace(/ 1 {2}one\n[\s\S]* 4 {2}four/, ` │ ${a}\n │ ${b}`);
  const logged = (command) => [{ id: "x", name: "Bash", input: { command } }];
  assert.equal(request(cut("rm a", "b"), logged("rm ab")).code, "rm a\nb");
  const word = "x".repeat(55);
  assert.equal(request(cut(word, "yz"), logged(`${word}yz`)).code, `${word}yz`);
});

test("on a narrow screen the question stands right under the reasons, and is told from them", () => {
  const d = read(permit("mcp-narrow"));
  assert.equal(d.question, "Do you want to proceed?");
  assert.deepEqual(d.why, ["About the notes — Add Note Tool:", "Adds a note to a list in memory.", "This tool: notes — Add Note"]);
  assert.deepEqual(d.options, ["Yes", "Yes, and don't ask again for this tool in this project", "No"]);
  assert.equal(ad.permissions.wordsFor(d.options[1]).key, "permit.thisTool");
});

test("a hint the agent puts at the right of the title is not the title", () => {
  assert.equal(read(permit("fetch")).title, "Fetch · from the web-fetch agent");
  const hinted = permit("bash").replace("Bash command", `Bash command${" ".repeat(60)}ctrl+x r to report unwanted prompt`);
  assert.equal(request(hinted).key, request(permit("bash")).key);
});

test("an option is answered by its own number, one key", () => {
  assert.deepEqual(key(0), ["1"]);
  assert.deepEqual(key(3), ["4"]);
  assert.equal(key(9), null);
});
