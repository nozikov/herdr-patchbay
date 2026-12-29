import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PICTURES } from "../pictures-script.js";

let dir, folder;
before(() => { dir = mkdtempSync(join(tmpdir(), "chat-sent-")); folder = join(dir, "kept"); });
after(() => rmSync(dir, { recursive: true, force: true }));

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAAAAABX3VL4AAAAEElEQVR4nGNkYGBgYGBgAAAAEQADNlUSvwAAAABJRU5ErkJggg==", "base64");
function ask(job) {
  const r = spawnSync("python3", ["-I", "-c", PICTURES, JSON.stringify({ folder, machine: null, jobs: [job] })], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout)[0];
}
const sent = (path, as, of, side = 1344) => ({ kind: "sent", as, path, of, side });
const onMac = { skip: process.platform !== "darwin" && "sips is a macOS program" };

test("a picture once shown as sent is still shown after its file is deleted, also enlarged", onMac, () => {
  const path = join(dir, "a.png");
  writeFileSync(path, PNG);
  const first = ask(sent(path, "file", "log|c1|a"));
  assert.equal(first.state, "ok");
  rmSync(path);
  assert.deepEqual(ask(sent(path, "file", "log|c1|a")), first);
  assert.deepEqual(ask(sent(path, "file", "log|c1|a", 2560)), first);
  assert.equal(ask(sent(path, "file", "log|c2|a")).state, "gone", "another send of the same path was never seen");
});

test("a page is read where it lies while it is there, and from the kept copy afterwards", () => {
  const path = join(dir, "p.html");
  writeFileSync(path, "<p>one</p>");
  assert.match(ask(sent(path, "page", "log|c1|p")).file, /p\.html$/);
  rmSync(path);
  const kept = ask(sent(path, "page", "log|c1|p"));
  assert.equal(kept.state, "ok");
  assert.ok(kept.file.startsWith(folder) && existsSync(kept.file));
  assert.equal(readFileSync(kept.file, "utf8"), "<p>one</p>");
});

test("a sent file that was never seen and is not there says so", () => {
  assert.equal(ask(sent(join(dir, "none.png"), "file", "log|c3|n")).state, "gone");
});
