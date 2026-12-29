import { test } from "node:test";
import assert from "node:assert/strict";
import { stampTime } from "../lib/log-time.js";

test("stampTime: firstAt is the earliest, lastAt the latest time, whatever the order of the records", () => {
  const s = { firstAt: 0, lastAt: 0 };
  const at = (iso) => Date.parse(iso);
  assert.equal(stampTime(s, "2026-10-21T06:42:30.000Z"), at("2026-10-21T06:42:30.000Z"));
  stampTime(s, "2026-10-21T06:42:50.000Z");
  stampTime(s, "2026-10-21T06:42:10.000Z");
  stampTime(s, "2026-10-21T06:42:40.000Z");
  assert.deepEqual(s, { firstAt: at("2026-10-21T06:42:10.000Z"), lastAt: at("2026-10-21T06:42:50.000Z") });
});

test("stampTime: a record without a time gives NaN and leaves firstAt and lastAt alone", () => {
  const s = { firstAt: 5, lastAt: 9 };
  assert.ok(Number.isNaN(stampTime(s, undefined)));
  assert.ok(Number.isNaN(stampTime(s, "not a time")));
  assert.deepEqual(s, { firstAt: 5, lastAt: 9 });
});
