import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { find } = await import("../io/session-id.js");
const ROLLOUT = "/h/.codex/sessions/2026/12/22/rollout-2026-12-22T14-47-37-01a29d94-0d9d-7121-91d4-115462729bcb.jsonl";

test("the Codex lookup never waits for the network: lsof is told not to ask for the names of the hosts a session is connected to", () => {
  const bin = mkdtempSync(join(tmpdir(), "pb-lsof-"));
  try {
    writeFileSync(join(bin, "lsof"), `#!/bin/sh\ncase "$1" in -n*) echo "n${ROLLOUT}";; esac\n`, { mode: 0o755 });
    const r = spawnSync("sh", ["-c", find, "patchbay", "99999999"], { encoding: "utf8", env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
    assert.equal(r.stdout.trim(), ROLLOUT);
  } finally { rmSync(bin, { recursive: true, force: true }); }
});
