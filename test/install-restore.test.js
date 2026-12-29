import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, lstatSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, readlinkSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = fileURLToPath(new URL("..", import.meta.url));

const put = (path, text) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};

function smallRepo(dir) {
  const repo = join(dir, "repo");
  cpSync(join(REPO, "scripts"), join(repo, "scripts"), { recursive: true });
  put(join(repo, "mods/patchbay/mod.json"), "{}");
  put(join(repo, "mods/patchbay/bin/patchbay-state"), "#!/bin/sh\n");
  put(join(repo, "mods/patchbay/skills/patchbay-sessions/SKILL.md"), "skill\n");
  put(join(repo, "usage-limits/mods/usage-limits/mod.json"), "{}");
  put(join(repo, "layouts/patchbay.json"), "{}");
  put(join(repo, "themes/patchbay-dark.json"), "{}");
  writeFileSync(join(repo, "scripts/secrets-install.sh"), "#!/bin/zsh\nprint secrets-installer-ran\n", { mode: 0o755 });
  return repo;
}

function ownersHome(home) {
  const app = join(home, ".config/herdr-app");
  put(join(app, "mods/mine/mod.json"), "mine\n");
  put(join(app, "mods/patchbay/mod.json"), "an older build\n");
  put(join(app, "layouts/mine.json"), "mine\n");
  put(join(app, "themes/mine.json"), "mine\n");
  put(join(app, "settings.json"), "{ \"theme\": \"mine\" }\n");
  put(join(app, "keys.json"), "{\n  \"global\": {\n    \"cmd-9\": \"mine\"\n  }\n}\n");
  put(join(home, ".local/bin/patchbay-state"), "my own command\n");
  put(join(home, ".claude/skills/patchbay-sessions/SKILL.md"), "my own skill\n");
  put(join(home, ".claude/settings.json"), "mine\n");
}

const contents = (path, stat) => (stat.isSymbolicLink() ? `-> ${readlinkSync(path)}` : readFileSync(path, "utf8"));

function filesOf(dir, base = "") {
  return readdirSync(join(dir, base)).sort().flatMap((name) => {
    const at = join(base, name), path = join(dir, at), stat = lstatSync(path);
    if (name === ".patchbay-backup") return [];
    return stat.isDirectory() ? filesOf(dir, at) : [[at, contents(path, stat)]];
  });
}

const script = (repo, home, name, args = []) => spawnSync("/bin/zsh", ["-f", join(repo, "scripts", name), ...args],
  { env: { PATH: process.env.PATH, HOME: home }, encoding: "utf8" });

test("installing twice and then uninstalling leaves a person's own setup as it was", () => {
  const dir = mkdtempSync(join(tmpdir(), "pb-restore-"));
  try {
    const repo = smallRepo(dir), home = join(dir, "home with spaces");
    ownersHome(home);
    const before = filesOf(home);
    for (let run = 0; run < 2; run++) {
      const r = script(repo, home, "install.sh", ["--no-check"]);
      assert.equal(r.status, 0, r.stderr);
    }
    const gone = script(repo, home, "uninstall.sh");
    assert.equal(gone.status, 0, gone.stderr);
    assert.ok(!gone.stdout.includes("secrets-installer-ran"), "no secrets program was there to remove");
    const kept = ".config/herdr-app/data/patchbay/config.json";
    assert.deepEqual(filesOf(home).filter(([file]) => file !== kept), before);
    assert.deepEqual(JSON.parse(readFileSync(join(home, kept), "utf8")), { access: "full" });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("uninstall removes what was copied by hand from this repository and keeps what a person changed", () => {
  const dir = mkdtempSync(join(tmpdir(), "pb-byhand-"));
  try {
    const repo = smallRepo(dir), home = join(dir, "home");
    const app = join(home, ".config/herdr-app");
    cpSync(join(repo, "mods/patchbay"), join(app, "mods/patchbay"), { recursive: true });
    put(join(app, "mods/patchbay-chat/mod.json"), "my own build\n");
    const gone = script(repo, home, "uninstall.sh");
    assert.equal(gone.status, 0, gone.stderr);
    assert.ok(!existsSync(join(app, "mods/patchbay")));
    assert.ok(existsSync(join(app, "mods/patchbay-chat/mod.json")));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
