import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";

const { screenOf } = await import("../ui/frame.js");

const CONV = { items: [] };
const CASES = [
  [{ side: true, phase: "ready", conv: CONV }, "side-blank"],
  [{ side: true, addr: "t5", phase: "ended" }, "side-ended"],
  [{ side: true, addr: "t5", phase: "ready" }, "side-empty"],
  [{ side: true, addr: "t5", phase: "finding", conv: CONV }, "side-empty"],
  [{ addr: null, phase: "ready", conv: CONV }, "none"],
  [{ addr: "t1", phase: "ended" }, "ended"],
  [{ addr: "t1", phase: "unsupported" }, "unsupported"],
  [{ addr: "t1", phase: "none", kind: "codex" }, "picker"],
  [{ addr: "t1", phase: "none", kind: "claude" }, "notFound"],
  [{ addr: "t1", phase: "none", kind: null }, "notFound"],
  [{ addr: "t1", phase: "finding", conv: CONV }, "opening"],
  [{ addr: "t1", phase: "ready" }, "opening"],
  [{ addr: "t1", phase: "ready", conv: CONV }, "list"],
  [{ side: true, addr: "t5", phase: "ready", conv: CONV }, "list"],
];

for (const [chat, want] of CASES) {
  test(`screenOf, the screen the chat shows: ${JSON.stringify(chat)} is ${want}`, () => assert.equal(screenOf(chat), want));
}
