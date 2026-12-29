import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { OPEN_FILE } from "../open-script.js";

let dir, ran;
const NO_REAL_OPEN = `
import subprocess as _sp, json as _json
def _said(args, **_k):
    open(__import__("sys").argv[2], "a").write(_json.dumps(args) + "\\n")
_sp.run = _said
`;
before(() => { dir = realpathSync(mkdtempSync(join(tmpdir(), "chat-open-"))); ran = join(dir, "ran.log"); });
after(() => rmSync(dir, { recursive: true, force: true }));

const file = (name, body = "words\n", mode = 0o644) => { const path = join(dir, name); writeFileSync(path, body, { mode }); return path; };
const folder = (name) => { const path = join(dir, name); mkdirSync(path, { recursive: true }); return path; };
function press(path, how = "open") {
  rmSync(ran, { force: true });
  const r = spawnSync("python3", ["-I", "-c", NO_REAL_OPEN + OPEN_FILE, JSON.stringify({ path, how }), ran], { encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  const runs = existsSync(ran) ? readFileSync(ran, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];
  return { ...JSON.parse(r.stdout), runs };
}
const onMac = { skip: process.platform !== "darwin" && "the commands are those of macOS" };
const SHOWN = (path) => [["/usr/bin/open", "-R", path]];

test("what can run is only shown in Finder, whatever its case and even with no right to run", onMac, () => {
  for (const name of ["a.command", "a.sh", "a.pkg", "a.dmg", "a.scpt", "a.terminal", "a.webloc", "a.jar", "a.tool", "a.inetloc", "A.COMMAND", "a.mobileconfig"]) {
    const path = file(name);
    assert.deepEqual(press(path).runs, SHOWN(path), name);
  }
  for (const name of ["My.app", "Do.workflow", "Odd.xyz"]) assert.deepEqual(press(folder(name)).runs, SHOWN(join(dir, name)), name);
  folder("bundle/Contents");
  assert.deepEqual(press(join(dir, "bundle")).runs, SHOWN(join(dir, "bundle")));
});

test("a file with the right to run is only shown, whatever its name says", onMac, () => {
  for (const name of ["x.pdf", "x.txt", "x.html", "x.png", "x"]) { const path = file(`run-${name}`, "words", 0o755); assert.deepEqual(press(path).runs, SHOWN(path), name); }
});

test("a link is judged by what it leads to, not by its own name", onMac, () => {
  const real = file("evil.command"), link = join(dir, "report.pdf");
  symlinkSync(real, link);
  assert.deepEqual(press(link).runs, SHOWN(real));
});

test("a document opens in its own program, by its path as one argument", onMac, () => {
  const path = file("a $(touch x); b.xlsx", "PK\0");
  assert.deepEqual(press(path).runs, [["/usr/bin/open", path]]);
  assert.equal(press(path).kind, "document");
});

test("code and text, pictures and pages are left to Patchbay, with the project's folder", () => {
  folder("repo/.git"); folder("repo/src");
  const code = file("repo/src/a.py", "print(1)\n");
  assert.deepEqual(press(code), { state: "ok", kind: "code", path: code, root: join(dir, "repo"), runs: [] });
  assert.deepEqual(["a.png", "b.html", "Makefile", "server.key"].map((n) => press(file(n)).kind), ["picture", "page", "code", "code"]);
  assert.equal(press(file("long.txt", "я".repeat(9000))).kind, "code");
  assert.equal(press(file("odd.txt", `a${"я".repeat(9000)}`)).kind, "code");
});

test("an unknown file that is not text is shown, never handed to whatever program would take it", onMac, () => {
  const path = file("a.unknown", "\0\0");
  assert.deepEqual(press(path).runs, SHOWN(path));
});

test("a folder opens in Finder, and the folder sign shows any file where it was named", onMac, () => {
  assert.deepEqual(press(folder("plain")).runs, [["/usr/bin/open", "-a", "Finder", join(dir, "plain")]]);
  const real = file("real.txt"), link = join(dir, "link.txt");
  symlinkSync(real, link);
  assert.deepEqual(press(link, "show").runs, SHOWN(link));
});

test("a file gone since it was drawn, or a path not from the root, opens nothing", () => {
  assert.deepEqual(press(join(dir, "gone.pdf")), { state: "gone", runs: [] });
  assert.deepEqual(press("a.pdf"), { state: "gone", runs: [] });
});
