import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, reset } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";
import { boardWorlds, buildBoard, repoIndex, OTHER } from "../lib/tasks.js";

const { segmented } = await import("../ui/controls.js");
const DAY = 86400000;
const NOW = 100 * DAY;
const WORLDS = [{ id: "work", name: "Work" }, { id: "prod", name: "Prod" }, { id: "home", name: "Home" }];
const board = (...cards) => ({ columns: [{ id: "todo", cards }, { id: "review", cards: [] }] });
const card = (worldId, o = {}) => ({ worldId, fresh: false, state: null, ...o });

test("a world's chip gets the dot when any of its cards has the card's own blue dot: a fresh card or a finished session not opened", () => {
  const b = board(card("work", { fresh: true }), card("prod"), card("prod", { state: "done" }), card(null));
  assert.deepEqual(boardWorlds(b, WORLDS, "Other"), [
    { id: "work", name: "Work", news: true }, { id: "prod", name: "Prod", news: true }, { id: OTHER, name: "Other", news: false }]);
});

test("a world with only seen cards has no dot, and a world with no cards has no chip", () => {
  assert.deepEqual(boardWorlds(board(card("prod"), card(null, { fresh: true })), WORLDS, "Other"), [
    { id: "prod", name: "Prod", news: false }, { id: OTHER, name: "Other", news: true }]);
});

test("a new MR from someone else in a world's repo lights that world's chip until it is seen", () => {
  const cfg = { trackers: { gitlab: { url: "https://git.x.com" } }, worlds: [
    { id: "work", name: "Work", hue: 305, projects: [{ id: "shop", name: "shop", folder: "/r/shop" }] }] };
  const index = repoIndex(cfg, { "/r/shop": "git.x.com/grp/shop" });
  const mr = { source: "gitlab", id: "gitlab:grp/shop!1", iid: 1, repo: "grp/shop", title: "m1", url: "u/1", author: "bob", mine: false,
    draft: false, branch: "b1", updatedAt: NOW - DAY, notes: 0, head: "h1", headAt: NOW - DAY, reviewedAt: null, reviewedHead: null };
  const whole = (mrs) => buildBoard({ issues: [], mrs: [mr], seen: { at: NOW - 2 * DAY, mrs, issues: [] } },
    { config: cfg, index, sessions: [], now: NOW, world: null, expanded: new Set(["review"]) });
  assert.deepEqual(boardWorlds(whole({}), cfg.worlds, "Other"), [{ id: "work", name: "Work", news: true }]);
  assert.deepEqual(boardWorlds(whole({ [mr.id]: { head: "h1", notes: 0 } }), cfg.worlds, "Other"), [{ id: "work", name: "Work", news: false }]);
});

test("segmented draws the unread dot after the label of a chip marked with news, and only there", () => {
  const tk = tokens(true);
  reset();
  segmented("seg", [["all", "All"], ["work", "Work", true], ["prod", "Prod", false]], "all", () => {}, tk);
  const dots = state.calls.filter((x) => x[0] === "bg" && x[1] === tk.color.unread);
  assert.equal(dots.length, 1);
  const workAt = state.calls.findIndex((x) => x[0] === "id" && x[1] === "seg-work");
  const prodAt = state.calls.findIndex((x) => x[0] === "id" && x[1] === "seg-prod");
  const dotAt = state.calls.findIndex((x) => x[0] === "bg" && x[1] === tk.color.unread);
  assert.ok(workAt < dotAt && dotAt < prodAt, "the dot belongs to the Work chip");
});
