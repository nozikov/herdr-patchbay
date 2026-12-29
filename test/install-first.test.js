import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, mkdirSync, writeFileSync, existsSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = fileURLToPath(new URL("..", import.meta.url));

function smallRepo(dir) {
  const repo = join(dir, "a repo with spaces");
  cpSync(join(REPO, "scripts"), join(repo, "scripts"), { recursive: true });
  for (const mod of ["mods/patchbay", "usage-limits/mods/usage-limits"]) {
    mkdirSync(join(repo, mod), { recursive: true });
    writeFileSync(join(repo, mod, "mod.json"), "{}");
  }
  writeFileSync(join(repo, "scripts", "secrets-install.sh"), "#!/bin/zsh\nprint secrets-installer-ran\n", { mode: 0o755 });
  return repo;
}

function scene(run) {
  const dir = mkdtempSync(join(tmpdir(), "pb-first-"));
  try {
    const home = join(dir, "a home with spaces");
    mkdirSync(join(home, ".config", "herdr-app"), { recursive: true });
    run({ dir, home, repo: smallRepo(dir), app: join(home, ".config", "herdr-app") });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

const install = (repo, home, args = [], env = {}) => spawnSync("/bin/zsh", ["-f", join(repo, "scripts", "install.sh"), "--no-check", ...args],
  { env: { PATH: process.env.PATH, HOME: home, ...env }, encoding: "utf8" });

test("a first install brings usage-limits with the layout's mods and leaves the secrets program out", () => scene(({ repo, home, app }) => {
  const r = install(repo, home);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(existsSync(join(app, "mods", "usage-limits", "mod.json")));
  assert.ok(!r.stdout.includes("secrets-installer-ran"), r.stdout);
  assert.match(r.stdout, /--with-secrets/);
}));

test("the secrets program is installed when asked for, and updated once it is there", () => scene(({ repo, home, app }) => {
  assert.match(install(repo, home, ["--with-secrets"]).stdout, /secrets-installer-ran/);
  mkdirSync(join(app, "data", "patchbay", "secrets", "bin"), { recursive: true });
  assert.match(install(repo, home).stdout, /secrets-installer-ran/);
}));

test("without Node.js the install says what to get and changes nothing", () => scene(({ dir, repo, home, app }) => {
  const bare = join(dir, "bin");
  mkdirSync(bare);
  for (const tool of ["git", "mkdir", "cp", "rm", "mv", "diff", "date", "chmod", "ln", "readlink", "cmp", "grep"]) {
    const at = spawnSync("/bin/sh", ["-c", `command -v ${tool}`], { encoding: "utf8" }).stdout.trim();
    symlinkSync(at, join(bare, tool));
  }
  const r = install(repo, home, [], { PATH: bare });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Node\.js 22\.15 or newer/);
  assert.equal(existsSync(join(app, "mods")), false);
}));

test("before the Herdr app has ever run, the install says so and changes nothing", () => scene(({ repo, home, app }) => {
  rmSync(app, { recursive: true });
  const r = install(repo, home);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /start Herdr once/i);
  assert.equal(existsSync(app), false);
}));
