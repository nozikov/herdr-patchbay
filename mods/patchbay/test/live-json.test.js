import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { outputs } from "./live-json-cases.mjs";

const BASE = JSON.parse(readFileSync(new URL("./fixtures/live-json.json", import.meta.url), "utf8"));

test("liveAgents, liveSessions and liveShells: the JSON of every case, key order included, is the one captured before live.js was split", () => {
  const now = outputs();
  assert.deepEqual(Object.keys(now), Object.keys(BASE));
  for (const [name, json] of Object.entries(BASE)) assert.equal(now[name], json, name);
});
