import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { reset, mount, fakeCx, fakeExec, inSpace, installStorage } from "./helpers.mjs";

beforeEach(() => { reset(); installStorage(); });

test("a read of the tree Herdr stopped halfway ends by the clock, so the panel does not stay at «Loading files…»", async () => {
  inSpace("/r");
  fakeExec({ dirs: { "/r": () => new Promise(() => {}) } });
  const realNow = Date.now, start = realNow();
  const cx = fakeCx();
  const { f } = mount(cx);
  for (let i = 0; i < 20; i++) await Promise.resolve();
  assert.equal(f.loading, true);
  fakeExec({ dirs: { "/r": [{ name: "a.txt" }] } });
  try {
    Date.now = () => start + 44000;
    f.refresh(cx);
    assert.equal(f.entries.has(""), false);
    Date.now = () => start + 46000;
    f.refresh(cx);
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  } finally { Date.now = realNow; }
  assert.equal(f.loading, false);
  assert.deepEqual(f.entries.get("").map((e) => e.name), ["a.txt"]);
});
