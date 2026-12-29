import { test } from "node:test";
import assert from "node:assert/strict";
import { noVisits, visited, stepVisits, VISITS_KEPT, WAIT_FOR_FOCUS_MS } from "../lib/visits.js";

const walk = (ids) => ids.reduce((h, id) => visited(h, id, 0), noVisits());
const all = () => true;
const go = (h, dir, alive = all) => { const r = stepVisits(h, dir, alive, 0); return r ? visited(r.h, r.id, 0) : null; };
const here = (h) => h.list[h.at];

test("the owner's example: 1 → 2 → 3, then ⌘[ is 2, ⌘[ is 1, ⌘] is 2, ⌘] is 3", () => {
  let h = walk(["s1", "s2", "s3"]);
  h = go(h, -1); assert.equal(here(h), "s2");
  h = go(h, -1); assert.equal(here(h), "s1");
  assert.equal(go(h, -1), null, "nothing before the first");
  h = go(h, 1); assert.equal(here(h), "s2");
  h = go(h, 1); assert.equal(here(h), "s3");
  assert.equal(go(h, 1), null, "nothing after the last");
});

test("going somewhere new after going back drops the forward part, as a browser does", () => {
  let h = walk(["s1", "s2", "s3"]);
  h = go(h, -1);
  h = visited(h, "s4", 0);
  assert.deepEqual(h.list, ["s1", "s2", "s4"]);
  assert.equal(go(h, 1), null);
});

test("staying on one session is one visit, and a closed session is stepped over", () => {
  const h = walk(["s1", "s1", "s2", "s3"]);
  assert.deepEqual(h.list, ["s1", "s2", "s3"]);
  assert.equal(here(go(h, -1, (id) => id !== "s2")), "s1");
});

test("while ⌘[ waits for Herdr to show the session, the old focus is not taken for a new visit; after the wait it is", () => {
  const h = walk(["s1", "s2", "s3"]);
  const r = stepVisits(h, -1, all, 0);
  assert.equal(visited(r.h, "s3", 100), r.h, "the old focus still shows: no new visit");
  assert.equal(here(visited(r.h, "s2", 100)), "s2");
  assert.deepEqual(visited(r.h, "s5", WAIT_FOR_FOCUS_MS + 1).list, ["s1", "s2", "s5"]);
});

test("the history keeps the last VISITS_KEPT sessions", () => {
  const h = walk(Array.from({ length: VISITS_KEPT + 5 }, (_, i) => `s${i}`));
  assert.equal(h.list.length, VISITS_KEPT);
  assert.equal(here(h), `s${VISITS_KEPT + 4}`);
});
