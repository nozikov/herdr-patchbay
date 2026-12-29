import "./stubs/hooks.mjs";
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { state } from "./stubs/ui.mjs";
import { chatOf } from "./rows-snapshot.mjs";
import { lettersIn, lettersOf, keyOfLetter } from "../letters.js";
const { LOOK_AGAIN_MS, LOOKS_AT_ONCE } = await import("../chat/letter-cards.js");

const T0 = 1_800_000_000_000, HOUR_MS = 3600000, READS_MS = 300;
const TEXT = "[be / API] Done: It works.";
const RECORD = { kind: "done", session: { id: "s1", name: "API" } };
const settled = () => new Promise((resolve) => { setTimeout(resolve, READS_MS); });
let home, now, redraws;
const cx = { spawn(f) { f(cx); }, notify() { redraws++; } };
const keyOf = (text) => keyOfLetter(lettersIn(text)[0]);
const save = (text, body) => writeFileSync(join(home, "data", "patchbay", "report-cards", `${keyOf(text)}.json`), body);
const item = (text, at = T0) => ({ kind: "user", id: "u1", text, at });

beforeEach((t) => {
  now = T0;
  redraws = 0;
  t.mock.method(Date, "now", () => now);
  home = mkdtempSync(join(tmpdir(), "pb-letter-cards-"));
  mkdirSync(join(home, "data", "patchbay", "report-cards"), { recursive: true });
  state.appHome = home;
});
afterEach(() => { state.appHome = undefined; rmSync(home, { recursive: true, force: true }); });

test("a report's card is read once and redraws the chat", async () => {
  save(TEXT, JSON.stringify(RECORD));
  const c = chatOf([item(TEXT), item("[see below] plain words")]);
  c.letterCardsSoon(cx);
  await settled();
  assert.equal(c.rows().find((r) => r.kind === "report").card.state, "done");
  assert.equal(redraws, 1);
  save(TEXT, "{}");
  now += HOUR_MS;
  c.letterCardsSoon(cx);
  await settled();
  assert.equal(redraws, 1);
});

test("a fresh report whose card is not there yet is looked for again, an old one is not", async () => {
  const fresh = chatOf([item(TEXT)]), old = chatOf([item(TEXT, T0 - HOUR_MS)]);
  for (const c of [fresh, old]) c.letterCardsSoon(cx);
  await settled();
  save(TEXT, JSON.stringify(RECORD));
  for (const c of [fresh, old]) c.letterCardsSoon(cx);
  await settled();
  assert.deepEqual([fresh, old].map((c) => c.rows().find((r) => r.kind === "report").card.state), [null, null]);
  now += LOOK_AGAIN_MS;
  for (const c of [fresh, old]) c.letterCardsSoon(cx);
  await settled();
  assert.deepEqual([fresh, old].map((c) => c.rows().find((r) => r.kind === "report").card.state), ["done", null]);
});

test("a broken card leaves the report as its words say it", async () => {
  save(TEXT, "{");
  const c = chatOf([item(TEXT, T0 - HOUR_MS)]);
  c.letterCardsSoon(cx);
  await settled();
  assert.equal(c.rows().find((r) => r.kind === "report").card.name, "API");
});

test("drawing a long conversation works out no key: a hash of every report at once would outlast Herdr's time for a frame", () => {
  const items = Array.from({ length: 200 }, (_, i) => ({ ...item(`[be / API] Step ${i}`), id: `u${i}` }));
  const c = chatOf(items), withKeys = () => items.filter((x) => lettersOf(x)[0].key).map((x) => x.id);
  c.rows();
  assert.deepEqual(withKeys(), []);
  c.letterCardsSoon(cx);
  assert.deepEqual(withKeys(), items.slice(-LOOKS_AT_ONCE).map((x) => x.id));
  c.letterCardsSoon(cx);
  assert.equal(withKeys().length, 2 * LOOKS_AT_ONCE);
});
