import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { builtSecretProgram } from "./secrets-build.mjs";
import { cdhashOf, cli, handoverSocketOf, listing, otherBuild, startDaemon, stopDaemon, tempDir, waitFor } from "./secrets-rig.mjs";
import { handoverReady, installedOf, listedOf, seedStore } from "./secrets-adopt-rig.mjs";

export const SCRIPT = fileURLToPath(new URL("../scripts/secrets-install.sh", import.meta.url));
const INFO = fileURLToPath(new URL("../scripts/Patchbay.Info.plist", import.meta.url));
const PACKAGE = fileURLToPath(new URL("../secrets", import.meta.url));
const INSTALL_LIMIT_MS = 90000;
export const VALUES = { token: "tok-SENTINEL-install", key: "key-SENTINEL-install" };
export const NOT_UPDATED = /secrets: NOT updated/;
export const OLDER = "0123456789abcdef";

const rig = { program: null, second: null, root: null, source: null, icon: null, daemons: [], scenes: [] };

export const second = () => rig.second;
export const root = () => rig.root;
export const binOf = (data) => join(data, "secrets", "bin");
export const bundleOf = (data) => join(binOf(data), "Patchbay.app");
export const markerOf = (data) => join(binOf(data), "updating");
export const previousOf = (data) => join(binOf(data), "previous");
export const unverifiedOf = (data) => join(binOf(data), "unverified");
export const stampOf = (data) => join(data, "secrets", "source.sha256");
export const hexOf = (place) => place.oldBuild.slice(0, 16);
export const keptOf = (place) => join(previousOf(place.data), hexOf(place), "Patchbay.app");
export const identity = (path) => {
  const info = statSync(path);
  return { ino: info.ino, mtimeMs: info.mtimeMs, bytes: readFileSync(path).toString("base64") };
};
export const shown = (result) => `${result.status}\n${result.stdout}\n${result.stderr}`;
export const changeSource = () => appendFileSync(join(rig.source, "Sources", "patchbay-secret", "main.swift"), "\n");

export async function setUp(prefix) {
  rig.program = await builtSecretProgram();
  rig.root = tempDir(prefix);
  rig.source = join(rig.root, "source");
  rig.second = otherBuild(rig.program, join(rig.root, "second"));
  rig.icon = join(rig.root, "Herdr.icns");
  writeFileSync(rig.icon, "icns");
  cpSync(join(PACKAGE, "Package.swift"), join(rig.source, "Package.swift"));
  cpSync(join(PACKAGE, "Sources"), join(rig.source, "Sources"), { recursive: true });
}

export async function tearDown() {
  for (const place of rig.scenes) if (place.agent) spawnSync(place.agent, ["stop"]);
  for (const daemon of rig.daemons) await stopDaemon(daemon);
  if (rig.root) rmSync(rig.root, { recursive: true, force: true });
}

export function installEnv(at, extra = {}) {
  const env = {
    ...process.env,
    HOME: join(at.dir, "home"),
    HERDR_APP_HOME: join(at.dir, "home", "herdr"),
    PATCHBAY_SECRETS_DATA: at.data,
    PATCHBAY_SECRETS_NO_LAUNCHD: "1",
    PATCHBAY_SECRETS_PREBUILT: rig.second,
    PATCHBAY_SECRETS_SOURCE: rig.source,
    PATCHBAY_SECRETS_ICON: rig.icon,
    PATCHBAY_SECRETS_TEST_STORE: at.newStore,
    PATCHBAY_SECRETS_TEST_PRESENCE: "yes",
    PATCHBAY_SECRETS_TEST_AGENT: at.agent ?? null,
    LANG: "en_US.UTF-8",
    ...extra,
  };
  for (const [name, value] of Object.entries(env)) if (value === null) delete env[name];
  return env;
}

export function install(at, extra = {}, args = []) {
  return spawnSync("zsh", [SCRIPT, ...args], { env: installEnv(at, extra), encoding: "utf8", timeout: INSTALL_LIMIT_MS });
}

export function installLater(at, extra = {}) {
  const child = spawn("zsh", [SCRIPT], { env: installEnv(at, extra), stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => { stdout += chunk; });
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  const done = new Promise((resolve) => child.once("exit", (status) => resolve({ status, stdout, stderr })));
  return { child, done };
}

export async function scene() {
  const dir = join(rig.root, `s${rig.scenes.length + 1}`);
  const data = join(dir, "d");
  const work = join(dir, "work");
  for (const folder of [data, work, join(dir, "home")]) mkdirSync(folder, { recursive: true });
  const place = { dir, data, work, store: join(dir, "old.json"), newStore: join(dir, "new.json") };
  rig.scenes.push(place);
  const first = install(place, { PATCHBAY_SECRETS_PREBUILT: rig.program });
  assert.equal(first.status, 0, shown(first));
  place.oldBuild = cdhashOf(installedOf(data));
  changeSource();
  return place;
}

export async function seeded() {
  const place = await scene();
  await seedStore(installedOf(place.data), place, VALUES);
  return place;
}

export async function oldDaemon(place) {
  const daemon = await startDaemon(installedOf(place.data), place.data, ["--store", `file:${place.store}`, "--presence", "yes"]);
  rig.daemons.push(daemon);
  await waitFor(() => handoverReady(place.data), "handover.sock");
  return daemon;
}

function agentText(place) {
  return [
    "#!/bin/zsh",
    `dir='${place.dir}'`,
    'mode=$(<$dir/agent-mode)',
    "case $1 in",
    "  stop)",
    "    [[ -f $dir/daemon.pid ]] || exit 0",
    "    pid=$(<$dir/daemon.pid)",
    "    rm -f $dir/daemon.pid",
    "    kill $pid 2>/dev/null || exit 0",
    "    for i in {1..200}; do kill -0 $pid 2>/dev/null || exit 0; sleep 0.05; done",
    "    exit 1 ;;",
    "  load)",
    "    build=$(codesign -dvvv \"$2\" 2>&1 | sed -n 's/^CDHash=//p')",
    "    print -r -- \"$build\" >> $dir/agent-loads",
    "    store=$dir/new.json",
    `    if [[ $build == ${place.oldBuild} ]]; then`,
    "      [[ $mode != refuse ]] || exit 1",
    "      store=$dir/old.json",
    "    else",
    "      [[ $mode != refuse && $mode != refuse-new ]] || exit 1",
    "      [[ $mode != empty ]] || store=$dir/empty.json",
    "    fi",
    "    \"$2\" daemon --data \"$3\" --store \"file:$store\" --presence yes < /dev/null > $dir/daemon.log 2>&1 &",
    "    print $! > $dir/daemon.pid",
    "    for i in {1..200}; do [[ -S $3/secrets/issuer.sock ]] && exit 0; sleep 0.05; done",
    "    exit 1 ;;",
    "esac",
    "",
  ].join("\n");
}

export function agentMode(place, mode) {
  writeFileSync(join(place.dir, "agent-mode"), mode);
}

export async function agentDaemon(place) {
  place.agent = join(place.dir, "agent");
  writeFileSync(place.agent, agentText(place), { mode: 0o755 });
  writeFileSync(join(place.dir, "empty.json"), "{}");
  agentMode(place, "normal");
  const loaded = spawnSync(place.agent, ["load", installedOf(place.data), place.data], { encoding: "utf8" });
  assert.equal(loaded.status, 0, `${loaded.stderr}${readFileSync(join(place.dir, "daemon.log"), "utf8")}`);
  await waitFor(() => handoverReady(place.data), "handover.sock");
}

export const agentLoads = (place) => readFileSync(join(place.dir, "agent-loads"), "utf8").trim().split("\n");

export const showValue = (place, name) => cli(installedOf(place.data), ["show", name, "--pipe", "--data", place.data]);

export const snapshot = (place) => ({ installed: identity(installedOf(place.data)), stamp: readFileSync(stampOf(place.data), "utf8") });

export function stillAsBefore(place, earlier, { previous = [] } = {}) {
  assert.deepEqual(identity(installedOf(place.data)), earlier.installed);
  assert.equal(readFileSync(stampOf(place.data), "utf8"), earlier.stamp);
  assert.ok(!existsSync(join(binOf(place.data), "new")));
  assert.ok(!existsSync(markerOf(place.data)));
  assert.deepEqual(listing(previousOf(place.data)), previous);
}

export function readableNames(place) {
  return listedOf(installedOf(place.data), place.data).filter((item) => !item.unreadable).map((item) => item.name).sort();
}

export function olderPrevious(place) {
  const app = join(previousOf(place.data), OLDER, "Patchbay.app");
  mkdirSync(app, { recursive: true });
  writeFileSync(join(app, "marker"), "older");
  return app;
}

export function standIn(place, name, { plan = 'print "1 0 handover"', adopt = "print A", verify = "exit 70", state } = {}) {
  const path = join(place.dir, name);
  const look = state
    ? `print -r -- "$(codesign -dvvv '${bundleOf(place.data)}' 2>&1 | sed -n 's/^CDHash=//p') $([[ -e '${markerOf(place.data)}' ]] && print marker || print none) $([[ -e '${keptOf(place)}' ]] && print previous || print none)" > '${state}'; `
    : "";
  const text = ["#!/bin/zsh", 'case " $* " in', `  *" --plan "*) ${plan} ;;`, `  *" --verify "*) ${verify} ;;`, `  *) ${look}${adopt} ;;`, "esac", ""];
  writeFileSync(path, text.join("\n"), { mode: 0o755 });
  return standInBuild(place, path);
}

function standInBuild(place, path) {
  const app = join(place.dir, `${path.split("/").pop()}-probe`, "Patchbay.app");
  mkdirSync(join(app, "Contents", "MacOS"), { recursive: true });
  cpSync(path, join(app, "Contents", "MacOS", "patchbay-secret"));
  cpSync(INFO, join(app, "Contents", "Info.plist"));
  mkdirSync(join(app, "Contents", "Resources"), { recursive: true });
  cpSync(rig.icon, join(app, "Contents", "Resources", "Patchbay.icns"));
  assert.equal(spawnSync("codesign", ["-s", "-", "-o", "runtime", "--force", app]).status, 0);
  const hash = cdhashOf(join(app, "Contents", "MacOS", "patchbay-secret"));
  assert.match(hash ?? "", /^[0-9a-f]{40}$/, "a stand-in bundle must have a cdhash, or the installer takes another state");
  assert.notEqual(hash, place.oldBuild, "the stand-in must be another build than the installed one");
  return path;
}

export function unsignedOver(path) {
  writeFileSync(path, "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  assert.equal(cdhashOf(path), undefined);
}

export function deadSocket(path) {
  const made = spawnSync("zsh", ["-c", `zmodload zsh/net/socket; zsocket -l '${path}'`]);
  assert.equal(made.status, 0);
  assert.ok(statSync(path).isSocket());
}

export const handoverSocket = (place) => handoverSocketOf(place.data);

export const lockOf = (data) => join(data, "secrets", "install.lock");

export async function lockHeld(place) {
  const script = `zmodload zsh/system; : >> '${lockOf(place.data)}'; zsystem flock -t 0 -f fd '${lockOf(place.data)}' || exit 1; print ready; read line`;
  const child = spawn("zsh", ["-c", script], { stdio: ["pipe", "pipe", "inherit"] });
  await new Promise((resolve, reject) => {
    child.stdout.once("data", resolve);
    child.once("exit", reject);
  });
  return { release: () => new Promise((resolve) => { child.once("exit", resolve); child.stdin.end(); }) };
}
