import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { typesOf } from "./exports-snapshot.mjs";

const BASE = JSON.parse(readFileSync(new URL("./fixtures/exports.json", import.meta.url), "utf8"));
const FAMILY = {
  "io.js": ["io.js"],
  "ui/sidebar.js": ["ui/sidebar.js"],
  "lib/settings.js": ["lib/settings.js", "lib/json-edit.js"],
  "lib/trackers.js": ["lib/trackers.js", "lib/tracker-base.js", "lib/trackers-gitlab.js", "lib/trackers-github.js"],
  "lib/claude-log.js": ["lib/claude-log.js", "lib/claude-tools.js", "lib/claude-tasks.js"],
  "lib/store.js": ["lib/store.js", "lib/session-merge.js", "lib/parked-store.js"],
};

test("every name the six big files exported before their split (fixtures/exports.json) has exactly one home among the old file and the files split out of it, with the same typeof; io.js, the door, still exports every name itself", async () => {
  for (const [old, files] of Object.entries(FAMILY)) {
    const homes = {};
    for (const f of files) {
      for (const [name, type] of Object.entries(typesOf(await import(new URL(`../${f}`, import.meta.url))))) (homes[name] ??= []).push([f, type]);
    }
    for (const [name, type] of Object.entries(BASE[old])) {
      assert.equal(homes[name]?.length, 1, `${old}: ${name} is exported by ${JSON.stringify(homes[name] ?? [])}`);
      assert.equal(homes[name][0][1], type, `${old}: typeof ${name}`);
    }
  }
});
