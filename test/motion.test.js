import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const ENDLESS = /\.(loop|spin)\(/;
const STEPPED = /\.frames\(/;
const BEHIND_MOTION = /\b(moving|pulses|moves\()/;
const AT_THE_SHARED_STEP = /\.frames\(\w+, STEP_MS\)/;
const MOD_CODE = /^mods\/[^/]+\/(?!test\/|vendor\/).*\.js$/;

const modFiles = () => execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "mods"], { cwd: root, encoding: "utf8" })
  .split("\n").filter((path) => MOD_CODE.test(path));

function linesOutsideTheRule(drawn, allowed) {
  const free = [];
  for (const path of modFiles()) {
    readFileSync(join(root, path), "utf8").split("\n").forEach((line, at) => {
      if (drawn.test(line) && !allowed.test(line)) free.push(`${path}:${at + 1}: ${line.trim()}`);
    });
  }
  return free;
}

test("every endless animation in the mods runs only while its light moves: one left on screen keeps the whole window drawing 30 frames a second", () => {
  assert.deepEqual(linesOutsideTheRule(ENDLESS, BEHIND_MOTION), []);
});

test("native frames in the mods tick only at the one shared step of a working light: a second pace would add its own frames to the window", () => {
  assert.deepEqual(linesOutsideTheRule(STEPPED, AT_THE_SHARED_STEP), []);
});

test("the shared step is 175 ms in every mod, the pace the owner chose on 21.12.2026: under six frames a second", () => {
  const paces = modFiles().flatMap((path) => [...readFileSync(join(root, path), "utf8").matchAll(/^const STEP_MS = (.+);$/gm)].map((found) => found[1]));
  assert.ok(paces.length > 0);
  assert.deepEqual([...new Set(paces)], ["175"]);
});
