import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync, cpSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const REPO = fileURLToPath(new URL("..", import.meta.url));
const ACCESS = join(REPO, "scripts/access.mjs");

const put = (path, text) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
};

function scratch(t) {
  const dir = mkdtempSync(join(tmpdir(), "pb-safety-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function smallRepo(dir) {
  const repo = join(dir, "repo");
  cpSync(join(REPO, "scripts"), join(repo, "scripts"), { recursive: true });
  put(join(repo, "mods/patchbay/mod.json"), "{}");
  put(join(repo, "mods/patchbay/bin/patchbay-state"), "#!/bin/sh\n");
  put(join(repo, "mods/patchbay/skills/patchbay-sessions/SKILL.md"), "skill\n");
  put(join(repo, "layouts/patchbay.json"), "{}");
  writeFileSync(join(repo, "scripts/secrets-install.sh"), "#!/bin/zsh\nprint secrets-installer-ran $*\n", { mode: 0o755 });
  return repo;
}

const contents = (path, stat) => (stat.isSymbolicLink() ? `-> ${readlinkSync(path)}` : readFileSync(path, "utf8"));

function filesOf(dir, base = "") {
  return readdirSync(join(dir, base)).sort().flatMap((name) => {
    const at = join(base, name), path = join(dir, at), stat = lstatSync(path);
    return stat.isDirectory() ? [[`${at}/`, ""], ...filesOf(dir, at)] : [[at, contents(path, stat)]];
  });
}

const script = (repo, env, name, args = []) => spawnSync("/bin/zsh", ["-f", join(repo, "scripts", name), ...args],
  { env: { PATH: `${dirname(process.execPath)}:/usr/bin:/bin`, ...env }, encoding: "utf8" });

for (const [what, broken] of [["is not JSON", "{ \"access\": \"full\", }"], ["is not an object", "null"]]) {
  test(`a config.json that ${what} stops the install before anything changes, so the owner's full access is not lost`, (t) => {
    const dir = scratch(t), repo = smallRepo(dir), home = join(dir, "home");
    put(join(home, ".config/herdr-app/data/patchbay/config.json"), broken);
    put(join(home, ".config/herdr-app/keys.json"), "{}");
    const before = filesOf(home);
    const r = script(repo, { HOME: home }, "install.sh", ["--no-check"]);
    assert.notEqual(r.status, 0, r.stdout);
    assert.match(r.stderr, /nothing changed/);
    assert.deepEqual(filesOf(home), before);
  });
}

function olderInstall(dir) {
  put(join(dir, "app/mods/patchbay/mod.json"), "{}");
  return { app: join(dir, "app"), file: join(dir, "app/data/patchbay/config.json") };
}

const access = (app, options = []) => spawnSync(process.execPath, [...options, ACCESS, app], { encoding: "utf8" });

test("keeping full access leaves the settings file readable by its owner only", (t) => {
  const { app, file } = olderInstall(scratch(t));
  put(file, "{}");
  chmodSync(file, 0o600);
  assert.equal(access(app).status, 0);
  assert.equal(statSync(file).mode & 0o777, 0o600);
});

test("a settings file made by the install is private", (t) => {
  const { app, file } = olderInstall(scratch(t));
  assert.equal(access(app).status, 0);
  assert.equal(statSync(file).mode & 0o777, 0o600);
});

test("a settings file kept elsewhere through a link stays a link, and its target gets the setting", (t) => {
  const dir = scratch(t), { app, file } = olderInstall(dir), target = join(dir, "dotfiles/config.json");
  put(target, "{\"language\":\"ru\"}");
  mkdirSync(dirname(file), { recursive: true });
  symlinkSync("../../../dotfiles/config.json", file);
  const r = access(app);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(lstatSync(file).isSymbolicLink());
  assert.deepEqual(JSON.parse(readFileSync(target, "utf8")), { language: "ru", access: "full" });
});

test("settings changed while the install was writing them are not overwritten", (t) => {
  const dir = scratch(t), { app, file } = olderInstall(dir), meanwhile = join(dir, "meanwhile.mjs");
  put(file, "{}");
  put(meanwhile, `import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
const write = fs.writeFileSync;
fs.writeFileSync = (path, ...rest) => {
  write(path, ...rest);
  if (String(path).endsWith(".tmp")) write(${JSON.stringify(file)}, '{"language":"ru"}');
};
syncBuiltinESMExports();
`);
  const r = access(app, ["--import", meanwhile]);
  assert.notEqual(r.status, 0, r.stdout);
  assert.equal(readFileSync(file, "utf8"), "{\"language\":\"ru\"}");
  assert.deepEqual(readdirSync(dirname(file)), ["config.json"]);
});

function ownersLinks(home) {
  const app = join(home, ".config/herdr-app");
  mkdirSync(join(home, ".local/bin"), { recursive: true });
  symlinkSync(join(app, "mods/patchbay/bin/patchbay-state"), join(home, ".local/bin/patchbay-state"));
  for (const where of [".claude", ".agents"]) {
    mkdirSync(join(home, where, "skills"), { recursive: true });
    symlinkSync(join(app, "mods/patchbay/skills/patchbay-sessions"), join(home, where, "skills/patchbay-sessions"));
  }
}

test("a trial install and its uninstall, with only HERDR_APP_HOME set, leave the real home and the secrets program alone", (t) => {
  const dir = scratch(t), repo = smallRepo(dir), home = join(dir, "home"), trial = join(dir, "trial");
  ownersLinks(home);
  mkdirSync(join(trial, "data/patchbay/secrets/bin"), { recursive: true });
  const before = filesOf(home);
  const env = { HOME: home, HERDR_APP_HOME: trial };
  const made = script(repo, env, "install.sh", ["--no-check", "--with-secrets"]);
  assert.equal(made.status, 0, made.stderr);
  assert.deepEqual(filesOf(home), before);
  const gone = script(repo, env, "uninstall.sh");
  assert.equal(gone.status, 0, gone.stderr);
  assert.deepEqual(filesOf(home), before);
  assert.doesNotMatch(made.stdout + gone.stdout, /secrets-installer-ran/);
});

test("HERDR_APP_HOME naming the usual folder is the owner's normal install", (t) => {
  const dir = scratch(t), repo = smallRepo(dir), home = join(dir, "home"), app = join(home, ".config/herdr-app");
  mkdirSync(app, { recursive: true });
  const r = script(repo, { HOME: home, HERDR_APP_HOME: `${app}/` }, "install.sh", ["--no-check"]);
  assert.equal(r.status, 0, r.stderr);
  assert.ok(lstatSync(join(home, ".local/bin/patchbay-state")).isSymbolicLink());
  assert.ok(lstatSync(join(home, ".claude/skills/patchbay-sessions")).isSymbolicLink());
});
