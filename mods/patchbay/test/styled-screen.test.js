import "./stubs/hooks.mjs";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { H, resetHost } from "./stubs/ui.mjs";

const { styledScreenOf } = await import("../io/styled-screen.js");
const bin = mkdtempSync(join(tmpdir(), "pb-styled-"));
after(() => rmSync(bin, { recursive: true, force: true }));

const CORE = `#!/usr/bin/env python3
import struct, sys, time
def frame(kind, body):
    sys.stdout.buffer.write(struct.pack("<BII", kind, 0, len(body)) + body)
    sys.stdout.buffer.flush()
sys.stdout.buffer.write(b"{}\\n")
REPLY
time.sleep(20)
`;

const run = (args) => new Promise((resolve) => {
  const [, , command, ...rest] = args;
  execFile(command, rest, { env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } }, (error, stdout, stderr) => resolve({ code: error ? error.code ?? 1 : 0, stdout, stderr }));
});

function coreThat(reply) {
  writeFileSync(join(bin, "hc"), CORE.replace("REPLY", reply));
  chmodSync(join(bin, "hc"), 0o755);
  resetHost({ hcResult: run });
}

test("the first drawn frame is the screen with its colours", async () => {
  coreThat('frame(0, b\'{"id": 2, "result": {}}\')\nframe(1, b"painted")');
  assert.equal(await styledScreenOf("t1"), "painted");
});

test("a core that answers with an error is left at once, not after the whole wait", async () => {
  coreThat('frame(0, b\'{"id": 2, "error": {"message": "no such terminal"}}\')');
  const began = performance.now();
  assert.equal(await styledScreenOf("t1"), null);
  assert.ok(performance.now() - began < 5000);
  assert.equal(H.hcs.length, 1);
});
