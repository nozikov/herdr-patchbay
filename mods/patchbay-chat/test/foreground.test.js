import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state } from "./stubs/ui.mjs";

const { foregroundArgv } = await import("../chat/foreground.js");

const answering = (reply) => { state.hc = async (args) => (args[0] === "get" ? reply() : {}); };

test("foregroundArgv: a fresh hc get; the argv only while the terminal is live, null when it is not or on any failure", async () => {
  answering(() => ({ stdout: JSON.stringify({ state: "live", foreground: { argv: ["vim", "a.txt"] } }) }));
  assert.deepEqual(await foregroundArgv("t1"), ["vim", "a.txt"]);
  answering(() => ({ stdout: JSON.stringify({ state: "exited", foreground: { argv: ["vim"] } }) }));
  assert.equal(await foregroundArgv("t1"), null);
  answering(() => ({ stdout: "not json" }));
  assert.equal(await foregroundArgv("t1"), null);
  answering(() => { throw new Error("hc gone"); });
  assert.equal(await foregroundArgv("t1"), null);
  answering(() => ({ stdout: JSON.stringify({ state: "live" }) }));
  assert.equal(await foregroundArgv("t1"), null);
});
