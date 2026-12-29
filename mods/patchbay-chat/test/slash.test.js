import { test } from "node:test";
import assert from "node:assert/strict";
import { commands, typing, match, opensMenu } from "../slash.js";
import { adapterFor } from "../agents/index.js";
import { FALLBACK } from "../lib.js";

test("slash: the /word being typed, only while the whole message is one command so far", () => {
  assert.equal(typing("/"), "");
  assert.equal(typing("/mo"), "mo");
  assert.equal(typing("/my:cmd"), "my:cmd");
  assert.equal(typing("/model x"), null);
  assert.equal(typing("hi /mo"), null);
});

test("slash: names that start with the word first, then names that contain it; 8 at most", () => {
  const list = ["compact", "context", "cost", "config", "mcp", "recover"].map((name) => ({ name }));
  assert.deepEqual(match(list, "co").map((c) => c.name), ["compact", "context", "cost", "config", "recover"]);
  assert.equal(match(adapterFor("claude").slash.names.map((name) => ({ name })), "").length, 8);
});

test("slash: built-ins carry a word key, the person's own commands their own words", async () => {
  const run = async () => ({ stdout: "mine\tMy own thing\nclear\tshadowed\nbare\t\n" });
  const list = await commands("claude", null, "/repo", run);
  assert.equal(list[0].name, adapterFor("claude").slash.names[0]);
  assert.equal(list[0].key, `slash.${adapterFor("claude").slash.names[0]}`);
  assert.deepEqual(list.find((c) => c.name === "mine"), { name: "mine", about: "My own thing" });
  assert.deepEqual(list.find((c) => c.name === "bare"), { name: "bare", key: "slash.own" });
  assert.equal(list.filter((c) => c.name === "clear").length, 1);
});

test("slash: Codex has its built-ins only, nothing scanned", async () => {
  let ran = false;
  const cx = await commands("codex", null, "/repo", async () => { ran = true; return { stdout: "" }; });
  assert.equal(ran, false);
  assert.deepEqual(cx.map((c) => c.name), adapterFor("codex").slash.names);
});

test("slash: a scan that fails gives the built-ins only, and is tried again next time", async () => {
  const list = await commands("claude", "m1", "/other", async () => { throw new Error("offline"); });
  assert.deepEqual(list.map((c) => c.name), adapterFor("claude").slash.names);
  const again = await commands("claude", "m1", "/other", async () => ({ stdout: "back\tAgain\n" }));
  assert.ok(again.some((c) => c.name === "back"));
});

test("slash: the person's own commands are scanned once per machine and folder", async () => {
  let runs = 0;
  const run = async (script, cwd, machine) => { runs += 1; return { stdout: `own-${machine ?? "here"}-${cwd.replaceAll("/", "")}\n` }; };
  await commands("claude", null, "/once", run);
  const second = await commands("claude", null, "/once", run);
  assert.equal(runs, 1);
  assert.ok(second.some((c) => c.name === "own-here-once"));
  await commands("claude", "m2", "/once", run);
  await commands("claude", null, "/twice", run);
  assert.equal(runs, 3);
});

test("slash: every built-in has its words in the chat's text", () => {
  for (const name of [...adapterFor("claude").slash.names, ...adapterFor("codex").slash.names, "own"]) assert.ok(Object.hasOwn(FALLBACK.text, `slash.${name}`), `no slash.${name}`);
});

test("slash: a command that opens a menu in the CLI (no arguments), prefixes too, as the CLI completes a prefix to its first match (/mo runs /model)", () => {
  assert.equal(opensMenu("claude", "/model"), "model");
  assert.equal(opensMenu("claude", "/mo"), "model");
  assert.equal(opensMenu("claude", "/model opus"), null);
  assert.equal(opensMenu("claude", "/clear"), null);
  assert.equal(opensMenu("codex", "/approvals"), "approvals");
  assert.equal(opensMenu("claude", "hello"), null);
});

test("commands: a chat that closed while its folder was read leaves no one waiting, as Herdr never answers a closed view: the next chat reads the folder itself", async () => {
  const never = new Promise(() => {});
  commands("claude", null, "/closed", () => never);
  let ran = 0;
  const list = await Promise.race([
    commands("claude", null, "/closed", async () => { ran++; return { stdout: "mine\tMine\n" }; }),
    new Promise((resolve) => setTimeout(resolve, 200, null)),
  ]);
  assert.equal(ran, 1);
  assert.deepEqual(list?.at(-1), { name: "mine", about: "Mine" });
});

test("commands: the folder is read in the asker's own turn, as Herdr may drop the answer to a call made from a bare promise callback", () => {
  let ran = false;
  commands("claude", null, "/own-turn", async () => { ran = true; return { stdout: "" }; });
  assert.equal(ran, true);
});
