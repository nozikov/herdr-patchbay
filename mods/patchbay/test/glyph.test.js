import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { glyphOf } from "../lib/glyph.js";

test("an agent whose Herdr icon is a picture on a plate (Codex) gets Patchbay's own monochrome glyph; any other keeps Herdr's icon", () => {
  const codex = glyphOf({ key: "codex", icon: "icons/codex.svg" });
  assert.equal(codex, "mods/patchbay/icons/agent-codex.svg");
  assert.ok(existsSync(new URL("../icons/agent-codex.svg", import.meta.url)));
  const svg = readFileSync(new URL("../icons/agent-codex.svg", import.meta.url), "utf8");
  assert.deepEqual([...new Set([...svg.matchAll(/\b(?:fill|stroke|stop-color|color)="([^"]*)"/g)].map((m) => m[1]))], ["currentColor"]);
  assert.ok(!/#[0-9a-f]{3,8}\b|rgba?\(|style=/i.test(svg), "no colour of its own");
  assert.equal(glyphOf({ key: "claude", icon: "icons/claude.svg" }), "icons/claude.svg");
  assert.equal(glyphOf({ key: "pi" }), null);
  assert.equal(glyphOf(null), null);
});
