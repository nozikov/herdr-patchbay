import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPTS = fileURLToPath(new URL("../scripts", import.meta.url));
const SWITCH = `do layout.switch {"name":"main"}`;

const put = (path, text, mode) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text, { mode });
};

const WINDOW = (layout) => `printf '{\\n  "zoom": 1.0,\\n  "layout": "${layout}",\\n  "errors": []\\n}\\n'`;
const NO_WINDOW = `echo "herdr-app: no Herdr window at $HERDR_APP_HOME/herdr-app.sock: Connection refused" >&2; exit 2`;
const BROKEN = `echo "herdr-app: the window did not answer" >&2; exit 1`;

function uninstall({ status, switched = "exit 0", at = "path" }) {
  const dir = mkdtempSync(join(tmpdir(), "pb-layout-"));
  try {
    const repo = join(dir, "repo"), home = join(dir, "home with spaces"), app = join(home, ".config/herdr-app");
    const log = join(dir, "log"), mod = join(app, "mods/patchbay/mod.json");
    cpSync(SCRIPTS, join(repo, "scripts"), { recursive: true });
    put(join(repo, "mods/patchbay/mod.json"), "{}");
    put(join(repo, "layouts/patchbay.json"), "{}");
    put(mod, "{}");
    put(join(app, "layouts/patchbay.json"), "{}");
    put(log, "");
    const bin = at === "home" ? join(home, ".local/bin") : join(dir, "bin");
    if (status) {
      put(join(bin, "herdr-app"), `#!/bin/sh
kept=gone; [ -e "${mod}" ] && kept=there
echo "$HERDR_APP_HOME|$kept|$*" >> "${log}"
case "$1" in status) ${status} ;; *) ${switched} ;; esac
`, 0o755);
    }
    const run = spawnSync("/bin/zsh", ["-f", join(repo, "scripts/uninstall.sh")],
      { env: { PATH: [join(dir, "bin"), dirname(process.execPath), "/usr/bin", "/bin"].join(":"), HOME: home }, encoding: "utf8" });
    const calls = readFileSync(log, "utf8").split("\n").filter(Boolean).map((line) => line.split("|"));
    return { run, calls, app, asked: calls.map(([, , args]) => args), removed: !existsSync(mod) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test("an open window on the patchbay layout goes back to Herdr's own before anything is removed", () => {
  const { run, calls, app, removed } = uninstall({ status: WINDOW("patchbay") });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(calls, [[app, "there", "status"], [app, "there", SWITCH]]);
  assert.ok(removed);
});

test("a window on another layout is left as it is", () => {
  const { run, asked, removed } = uninstall({ status: WINDOW("main") });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(asked, ["status"]);
  assert.ok(removed);
});

test("a window that will not switch stops the uninstall with a hint and nothing removed, so it is not left broken", () => {
  const { run, removed } = uninstall({ status: WINDOW("patchbay"), switched: "exit 1" });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /nothing was removed/);
  assert.ok(run.stderr.includes(`herdr-app do layout.switch '{"name":"main"}'`), run.stderr);
  assert.equal(removed, false);
});

test("a window that cannot say its layout stops the uninstall too", () => {
  for (const status of [BROKEN, "echo '{}'"]) {
    const { run, removed } = uninstall({ status });
    assert.equal(run.status, 1, status);
    assert.match(run.stderr, /nothing was removed/);
    assert.equal(removed, false);
  }
});

test("without a window there is nothing to switch", () => {
  const { run, asked, removed } = uninstall({ status: NO_WINDOW });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(asked, ["status"]);
  assert.ok(removed);
});

test("without herdr-app the uninstall goes on", () => {
  const { run, removed } = uninstall({ status: null });
  assert.equal(run.status, 0, run.stderr);
  assert.ok(removed);
});

test("herdr-app outside the PATH is found where Herdr links it", () => {
  const { run, asked } = uninstall({ status: WINDOW("patchbay"), at: "home" });
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(asked, ["status", SWITCH]);
});
