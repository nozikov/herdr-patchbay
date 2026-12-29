import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync, readdirSync, rmSync, statSync, readlinkSync, symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";

const SCRIPT = new URL("../scripts/install.sh", import.meta.url).pathname;
const MODS = new URL("../mods/", import.meta.url).pathname;

const install = (home) => spawnSync("zsh", [SCRIPT, "--no-check"], { env: { ...process.env, HERDR_APP_HOME: "", PATCHBAY_HOME: home }, encoding: "utf8" });
function installHome(home, extra = {}) {
  mkdirSync(join(home, ".config", "herdr-app"), { recursive: true });
  return spawnSync("zsh", [SCRIPT, "--no-check"], { env: { ...process.env, HERDR_APP_HOME: "", HOME: home, ...extra }, encoding: "utf8" });
}
const skillTarget = (home) => join(home, ".config", "herdr-app", "mods", "patchbay", "skills", "patchbay-sessions");

test("install brings every mod of the repo without its tests and leaves the data folder alone", () => {
  const home = mkdtempSync(join(tmpdir(), "pb-install-"));
  try {
    mkdirSync(join(home, "data", "patchbay"), { recursive: true });
    writeFileSync(join(home, "data", "patchbay", "store.json"), "kept");
    const r = install(home);
    assert.equal(r.status, 0, r.stderr);
    for (const name of readdirSync(MODS).filter((n) => existsSync(join(MODS, n, "mod.json")))) {
      assert.ok(existsSync(join(home, "mods", name, "mod.json")), name);
      assert.equal(existsSync(join(home, "mods", name, "test")), false, name);
    }
    assert.ok(existsSync(join(home, "mods", "patchbay", "skills", "patchbay-sessions", "SKILL.md")));
    assert.equal(readFileSync(join(home, "data", "patchbay", "store.json"), "utf8"), "kept");
    assert.ok(statSync(join(home, "mods", "patchbay", "bin", "patchbay-close")).mode & 0o111);
  } finally { rmSync(home, { recursive: true, force: true }); }
});

const folderOf = (home, ...path) => statSync(join(home, ...path)).ino;
const stampsOf = (home) => readdirSync(join(home, ".patchbay-backup")).filter((name) => name !== "original");

test("a second install touches only what changed, since Herdr reloads a replaced mod and never gives back the old copy's memory", () => {
  const home = mkdtempSync(join(tmpdir(), "pb-install-"));
  try {
    assert.equal(install(home).status, 0);
    const mods = readdirSync(join(home, "mods"));
    for (const name of mods) {
      writeFileSync(join(home, "mods", name, "jsconfig.json"), "{}");
      writeFileSync(join(home, "mods", name, "gpui-kit.d.ts"), "written by Herdr");
    }
    const before = new Map(mods.map((name) => [name, folderOf(home, "mods", name)]));
    const layout = statSync(join(home, "layouts", "patchbay.json")).mtimeMs;
    const same = install(home);
    assert.equal(same.status, 0, same.stderr);
    for (const name of mods) assert.equal(folderOf(home, "mods", name), before.get(name), name);
    assert.equal(statSync(join(home, "layouts", "patchbay.json")).mtimeMs, layout);
    assert.deepEqual(stampsOf(home), []);

    writeFileSync(join(home, "mods", "patchbay-ports", "main.js"), "an older build");
    writeFileSync(join(home, "mods", "patchbay-pane", "gone.js"), "a file the repo dropped");
    const changed = install(home);
    assert.equal(changed.status, 0, changed.stderr);
    assert.deepEqual(mods.filter((name) => folderOf(home, "mods", name) !== before.get(name)).sort(), ["patchbay-pane", "patchbay-ports"]);
    assert.equal(readFileSync(join(home, "mods", "patchbay-ports", "main.js"), "utf8"), readFileSync(join(MODS, "patchbay-ports", "main.js"), "utf8"));
    assert.equal(existsSync(join(home, "mods", "patchbay-pane", "gone.js")), false);
    assert.equal(stampsOf(home).length, 1);
    assert.deepEqual(readdirSync(join(home, ".patchbay-backup", stampsOf(home)[0], "mods")).sort(), ["patchbay-pane", "patchbay-ports"]);
  } finally { rmSync(home, { recursive: true, force: true }); }
});

const SLOW_WAYS_IN = ["cp", "rm"];

function recordingTools() {
  const dir = mkdtempSync(join(tmpdir(), "pb-tools-"));
  const log = join(dir, "log");
  writeFileSync(log, "");
  for (const tool of SLOW_WAYS_IN) {
    writeFileSync(join(dir, tool), `#!/bin/sh\nprintf '%s\\n' "${tool} $*" >> "${log}"\nexec /bin/${tool} "$@"\n`, { mode: 0o755 });
  }
  return { dir, calls: () => readFileSync(log, "utf8").split("\n").filter(Boolean) };
}

test("Herdr, which watches the mods folder, never sees half a mod: nothing is copied or deleted file by file there, the old folder goes to the backup and the new one comes in whole by a rename", () => {
  const home = mkdtempSync(join(tmpdir(), "pb-install-"));
  const tools = recordingTools();
  const env = { ...process.env, PATCHBAY_HOME: home, PATH: `${tools.dir}:${process.env.PATH}` };
  const run = () => spawnSync("zsh", [SCRIPT, "--no-check"], { env, encoding: "utf8" });
  try {
    assert.equal(run().status, 0);
    const ports = join(home, "mods", "patchbay-ports");
    writeFileSync(join(ports, "main.js"), "an older build");
    writeFileSync(join(ports, "jsconfig.json"), "written by Herdr");
    const old = statSync(ports).ino;
    const second = run();
    assert.equal(second.status, 0, second.stderr);
    const mods = `${join(home, "mods")}/`;
    const lastWord = (call) => call.split(" ").at(-1);
    assert.ok(tools.calls().length > 0);
    assert.deepEqual(tools.calls().filter((call) => call.startsWith("rm") ? call.includes(mods) : lastWord(call).startsWith(mods)), []);
    const kept = join(home, ".patchbay-backup", stampsOf(home)[0], "mods", "patchbay-ports");
    assert.equal(statSync(kept).ino, old);
    assert.equal(readFileSync(join(kept, "main.js"), "utf8"), "an older build");
    assert.deepEqual(readdirSync(home).filter((name) => name.startsWith(".patchbay-staging")), []);
  } finally {
    rmSync(home, { recursive: true, force: true });
    rmSync(tools.dir, { recursive: true, force: true });
  }
});

test("install links the patchbay-sessions skill into Claude's and the agents' skill folders", () => {
  const home = mkdtempSync(join(tmpdir(), "pb-skill-"));
  try {
    const r = installHome(home);
    assert.equal(r.status, 0, r.stderr);
    const target = skillTarget(home);
    for (const dir of [".claude", ".agents"]) {
      assert.equal(readlinkSync(join(home, dir, "skills", "patchbay-sessions")), target);
    }
    assert.ok(existsSync(join(target, "SKILL.md")));
    assert.equal(existsSync(join(home, ".config", "herdr-app", "mods", "patchbay", "test")), false);
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test("an owner's skill folder goes to the backup before the link is made", () => {
  const home = mkdtempSync(join(tmpdir(), "pb-skill-"));
  try {
    const claude = join(home, ".claude", "skills", "patchbay-sessions");
    mkdirSync(claude, { recursive: true });
    writeFileSync(join(claude, "owner.md"), "owner");
    const r = installHome(home);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(readlinkSync(claude), skillTarget(home));
    const backupRoot = join(home, ".config", "herdr-app", ".patchbay-backup");
    const stamps = readdirSync(backupRoot).filter((name) => name !== "original");
    assert.equal(stamps.length, 1);
    assert.equal(readFileSync(join(backupRoot, stamps[0], "skills", "claude", "patchbay-sessions", "owner.md"), "utf8"), "owner");
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test("a skill link into the installed mod is replaced without a backup", () => {
  const home = mkdtempSync(join(tmpdir(), "pb-skill-"));
  try {
    const link = join(home, ".claude", "skills", "patchbay-sessions");
    mkdirSync(join(home, ".claude", "skills"), { recursive: true });
    symlinkSync(skillTarget(home), link);
    const r = installHome(home);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(readlinkSync(link), skillTarget(home));
    const backupRoot = join(home, ".config", "herdr-app", ".patchbay-backup");
    assert.equal(readdirSync(backupRoot).some((name) => name !== "original"), false);
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test("with PATCHBAY_HOME set the skill is not linked into the owner's home", () => {
  const modHome = mkdtempSync(join(tmpdir(), "pb-mod-"));
  const home = mkdtempSync(join(tmpdir(), "pb-skill-"));
  try {
    const r = installHome(home, { PATCHBAY_HOME: modHome });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(existsSync(join(home, ".claude", "skills", "patchbay-sessions")), false);
    assert.equal(existsSync(join(home, ".agents", "skills", "patchbay-sessions")), false);
    assert.ok(existsSync(join(modHome, "mods", "patchbay", "skills", "patchbay-sessions", "SKILL.md")));
  } finally {
    rmSync(home, { recursive: true, force: true });
    rmSync(modHome, { recursive: true, force: true });
  }
});

test("uninstall removes the link of every command install makes", () => {
  const uninstall = readFileSync(new URL("../scripts/uninstall.sh", import.meta.url), "utf8");
  const made = /^COMMANDS=\((.*)\)$/m.exec(readFileSync(SCRIPT, "utf8"))[1].split(" ").map((entry) => entry.split("/").at(-1));
  assert.deepEqual(/for cmd in (.*); do/.exec(uninstall)[1].split(" "), made);
});

test("herdr-app outside the PATH is found where Herdr links it, and the installed mods are checked", () => {
  const home = mkdtempSync(join(tmpdir(), "pb-install-"));
  try {
    mkdirSync(join(home, ".config", "herdr-app"), { recursive: true });
    mkdirSync(join(home, ".local", "bin"), { recursive: true });
    writeFileSync(join(home, ".local", "bin", "herdr-app"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
    const env = { HOME: home, PATH: `${dirname(process.execPath)}:/usr/bin:/bin` };
    const r = spawnSync("/bin/zsh", ["-f", SCRIPT], { env, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /check passed: patchbay-chat/);
    assert.doesNotMatch(r.stdout, /were not checked/);
  } finally { rmSync(home, { recursive: true, force: true }); }
});
