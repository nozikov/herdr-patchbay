import { test } from "node:test";
import assert from "node:assert/strict";
import { trackerNews, withTrackerNews, newsSince } from "../lib/parked-news.js";

const H = 3600000;
const PARKED_AT = 100 * H;
const card = (over = {}) => ({ id: "s1", task: "AB-2039", parked: { at: PARKED_AT, reason: "waiting" }, seenAt: 0, notes: [], ...over });
const issue = (key, updatedAt) => ({ source: "jira", key, updatedAt });
const mr = (iid, title, updatedAt) => ({ source: "gitlab", iid, title, branch: "b", updatedAt });

test("news is the task and its MRs that changed in the trackers after the session was blocked", () => {
  const snap = { issues: [issue("AB-2039", PARKED_AT + H), issue("AB-2057", PARKED_AT + H)], mrs: [mr(1236, "AB-2039 fix", PARKED_AT + 2 * H), mr(7, "AB-2039 old", PARKED_AT - H)] };
  assert.equal(trackerNews(card(), snap), "AB-2039, !1236");
});

test("nothing changed after the block, or no task, or not blocked: no news", () => {
  const snap = { issues: [issue("AB-2039", PARKED_AT - H)], mrs: [mr(1, "AB-2039", PARKED_AT)] };
  assert.equal(trackerNews(card(), snap), null);
  assert.equal(trackerNews(card({ task: null }), { issues: [issue("AB-2039", PARKED_AT + H)] }), null);
  assert.equal(trackerNews(card({ parked: null }), { issues: [issue("AB-2039", PARKED_AT + H)] }), null);
  assert.equal(trackerNews(card(), null), null);
});

test("opening the session or writing a note counts as having looked: only changes after that are news", () => {
  const snap = { issues: [issue("AB-2039", PARKED_AT + 2 * H)], mrs: [] };
  assert.equal(newsSince(card({ seenAt: PARKED_AT + 3 * H })), PARKED_AT + 3 * H);
  assert.equal(trackerNews(card({ seenAt: PARKED_AT + 3 * H }), snap), null);
  assert.equal(trackerNews(card({ notes: [{ at: PARKED_AT + 3 * H, text: "checked" }] }), snap), null);
  assert.equal(trackerNews(card({ seenAt: PARKED_AT + H }), snap), "AB-2039");
});

test("only blocked cards get news; others pass through as they are", () => {
  const free = { id: "f", task: "AB-2039", parked: null };
  const [a, b] = withTrackerNews([card(), free], { issues: [issue("AB-2039", PARKED_AT + H)] });
  assert.equal(a.news, "AB-2039");
  assert.equal(b, free);
});
