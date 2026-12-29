import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, reset } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";

const { menuButton } = await import("../ui/controls.js");
const tk = tokens(true);
const has = (...call) => state.calls.some((x) => x.length === call.length && x.every((v, i) => v === call[i]));

test("a long branch picked in a filter is cut on the button, so the tools to the right of the filters stay in the window", () => {
  reset();
  menuButton("b", "Branch", { value: "feature/AB-101-ticket-500123-the-recipient-s-card" }, tk);
  assert.ok(has("max_w", 160) && has("truncate"));
  assert.ok(state.texts.includes("Branch:"));
});

test("a long commit message is capped at 220 and scrolls, and the files above it scroll too, so the commit's files stay in sight while a diff is open", async () => {
  const { detailColumn } = await import("../ui/git-side.js");
  reset();
  const d = { files: [{ path: "a.js", name: "a.js", depth: 0, change: "mod" }], picked: "a.js", subject: "s", body: "x\n".repeat(200), hash: "h", author: "a", at: 0, branches: [] };
  detailColumn({ detail: d, lang: "en", now: 0 }, tokens(true), (k) => k, {}, 320);
  assert.ok(has("max_h", 220));
  assert.ok(state.ids.includes("pb-git-files") && state.ids.includes("pb-git-message"));
  assert.equal(state.calls.filter((c) => c[0] === "overflow_y_scroll").length, 2);
});
