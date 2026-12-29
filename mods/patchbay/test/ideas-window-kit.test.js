import { test } from "node:test";
import assert from "node:assert/strict";
import { registerFileHooks, mkcx, stillRunning, forgetRunning } from "./ideas-window-kit.mjs";

registerFileHooks();

test("the kit waits for spawned work that ends on a real timer, so a slow machine's fs or exec is no flake", async () => {
  mkcx().spawn(() => new Promise((r) => setTimeout(r, 50)));
  assert.equal(await stillRunning(), 0);
});

test("the kit counts spawned work that never ends, which would race the next test's reset of the data folder", async () => {
  mkcx().spawn(() => new Promise(() => {}));
  assert.equal(await stillRunning(100), 1);
  forgetRunning();
});
