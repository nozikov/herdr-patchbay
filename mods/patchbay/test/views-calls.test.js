import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { snapshot } from "./views-snapshot.mjs";

const BASE = JSON.parse(readFileSync(new URL("./fixtures/views-calls.json", import.meta.url), "utf8"));
const NOW = snapshot();

test("every scene of the finish, worktrees, ideas and New session views draws the same builder calls, ids, texts and icons as before the views were split into named parts", () => {
  assert.deepEqual(Object.keys(NOW), Object.keys(BASE));
  for (const name of Object.keys(BASE)) {
    const [a, b] = [NOW[name], BASE[name]];
    assert.deepEqual(a.ids, b.ids, `${name}: ids`);
    assert.deepEqual(a.texts, b.texts, `${name}: texts`);
    assert.deepEqual(a.svgs, b.svgs, `${name}: icons`);
    assert.equal(a.count, b.count, `${name}: number of builder calls`);
    assert.equal(a.calls, b.calls, `${name}: builder calls`);
  }
});

test("every captured handler and key of those views does the same thing as before the split", () => {
  for (const name of Object.keys(BASE)) {
    assert.equal(NOW[name].handlers.length, BASE[name].handlers.length, `${name}: handlers`);
    NOW[name].handlers.forEach((h, i) => assert.deepEqual(h, BASE[name].handlers[i], `${name}: ${BASE[name].handlers[i][0]} ${BASE[name].handlers[i][1]}`));
  }
});

test("the scenes reach what the views draw and every key the ideas window handles", () => {
  const ids = Object.values(BASE).flatMap((s) => s.ids);
  for (const id of ["pb-wt-finish", "pb-wt-only", "pb-wt-force", "pb-wt-cancel", "pb-wt-close", "pb-wt-branch", "pb-wts-rm-a", "pb-wts-clean",
    "pb-idea-body", "pb-idea-save", "pb-idea-cancel", "pb-idea-del", "pb-idea-again", "pb-idea-go", "pb-idea-issue", "pb-idea-start", "pb-ideas-list",
    "pb-new-p-create", "pb-new-a-codex", "pb-new-adv", "pb-new-where-worktree", "pb-new-create", "pb-new-task"]) assert.ok(ids.includes(id), id);
  const heard = new Set(Object.values(BASE).flatMap((s) => s.handlers.filter((h) => h[2] !== "[]").map((h) => JSON.parse(h[2])[0]?.[0])));
  for (const name of ["cancel", "close", "move", "click", "edit", "issue", "remove", "save", "escape", "restore", "mark", "markMove", "markAll", "unmark", "place", "placeMove", "branch", "force", "only", "finish", "removeClean",
    "pickProject", "pickAgent", "where", "advanced", "toggleList", "keys", "create", "go", "start"]) assert.ok(heard.has(name), name);
});

test("the ideas' again button has no handler of its own: its click calls start", () => {
  const again = Object.values(NOW).flatMap((s) => s.handlers.filter((h) => h[0] === "pb-idea-again"));
  assert.ok(again.length > 0);
  for (const h of again) assert.deepEqual(JSON.parse(h[2]).map((call) => call[0]), ["start"], h[1]);
});
