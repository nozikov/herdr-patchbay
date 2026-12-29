import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { builtSecretProgram } from "./secrets-build.mjs";
import { cdhashOf, cli, listing, otherBuild, startDaemon, stopDaemon, tempDir } from "./secrets-rig.mjs";

const SCRIPT = fileURLToPath(new URL("../scripts/secrets-install.sh", import.meta.url));
const TEMPLATE = fileURLToPath(new URL("../scripts/tech.patchbay.secret.plist", import.meta.url));
const PACKAGE = fileURLToPath(new URL("../secrets", import.meta.url));
const INSTALL_LIMIT_MS = 60000;
const FOREIGN_WRITER = "00".repeat(20);

let program;
let root;
let home;
let data;
let source;
let second;
let icon;

const binDir = () => join(data, "secrets", "bin");
const bundle = () => join(binDir(), "Patchbay.app");
const installed = () => join(bundle(), "Contents", "MacOS", "patchbay-secret");
const fresh = () => join(binDir(), "new");
const bundleInfo = () => JSON.parse(
  spawnSync("plutil", ["-convert", "json", "-o", "-", join(bundle(), "Contents", "Info.plist")], { encoding: "utf8" }).stdout,
);
const stamp = () => join(data, "secrets", "source.sha256");
const identity = (path) => {
  const info = statSync(path);
  return { ino: info.ino, mtimeMs: info.mtimeMs };
};

function install(extra = {}, args = []) {
  const env = installEnv(extra);
  return spawnSync("zsh", [SCRIPT, ...args], { env, encoding: "utf8", timeout: INSTALL_LIMIT_MS });
}

function installEnv(extra) {
  return {
    ...process.env,
    HOME: home,
    HERDR_APP_HOME: join(home, "herdr"),
    PATCHBAY_SECRETS_DATA: data,
    PATCHBAY_SECRETS_NO_LAUNCHD: "1",
    PATCHBAY_SECRETS_PREBUILT: program,
    PATCHBAY_SECRETS_SOURCE: source,
    PATCHBAY_SECRETS_ICON: icon,
    ...extra,
  };
}

const changeSource = () => appendFileSync(join(source, "Sources", "patchbay-secret", "main.swift"), "\n");

before(async () => {
  program = await builtSecretProgram();
  root = tempDir("pbs-inst-");
  home = join(root, "home");
  data = join(root, "data");
  source = join(root, "source");
  second = otherBuild(program, join(root, "second"));
  icon = join(root, "Herdr.icns");
  writeFileSync(icon, "icns");
  mkdirSync(data);
  cpSync(join(PACKAGE, "Package.swift"), join(source, "Package.swift"));
  cpSync(join(PACKAGE, "Sources"), join(source, "Sources"), { recursive: true });
});

after(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});

test("first run builds and writes the source hash", () => {
  const result = install();
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.doesNotMatch(result.stdout, /unreadable/);
  assert.ok(statSync(installed()).mode & 0o100);
  assert.match(readFileSync(stamp(), "utf8").trim(), /^[0-9a-f]{64}$/);
  assert.equal(statSync(join(data, "secrets")).mode & 0o777, 0o700);
  assert.equal(spawnSync("codesign", ["--verify", "--strict", bundle()]).status, 0);
  assert.ok(!existsSync(fresh()));
  assert.deepEqual(listing(binDir()), ["Patchbay.app"]);
  assert.deepEqual(listing(home), []);
});

test("the program is the executable of an app bundle named Patchbay with Herdr's icon", () => {
  const info = bundleInfo();
  assert.equal(info.CFBundleIdentifier, "tech.patchbay.secret");
  assert.equal(info.CFBundleName, "Patchbay");
  assert.equal(info.CFBundleDisplayName, "Patchbay");
  assert.equal(info.CFBundleExecutable, "patchbay-secret");
  assert.equal(info.CFBundlePackageType, "APPL");
  assert.equal(info.CFBundleIconFile, "Patchbay");
  assert.equal(info.LSUIElement, true);
  assert.match(info.CFBundleShortVersionString, /^\d/);
  assert.equal(readFileSync(join(bundle(), "Contents", "Resources", "Patchbay.icns"), "utf8"), "icns");
  const shown = spawnSync("codesign", ["-dvvv", bundle()], { encoding: "utf8" }).stderr;
  assert.match(shown, /^Identifier=tech\.patchbay\.secret$/m);
  assert.match(shown, /runtime/);
  assert.equal(cdhashOf(bundle()), cdhashOf(installed()));
});

test("the bundled program answers itself as a peer, also through a link like the one in ~/.local/bin", async () => {
  const dir = join(root, "pd");
  const link = join(root, "patchbay-secret");
  symlinkSync(installed(), link);
  const daemon = await startDaemon(installed(), dir, ["--store", "memory", "--presence", "yes"]);
  try {
    for (const caller of [installed(), link]) {
      const listed = cli(caller, ["list", "--data", dir]);
      assert.equal(listed.status, 0, listed.stderr);
      assert.equal(JSON.parse(listed.stdout).ok, true);
    }
  } finally {
    await stopDaemon(daemon);
    rmSync(link, { force: true });
  }
});

test("second run with unchanged sources builds nothing", () => {
  const earlier = identity(installed());
  const hash = readFileSync(stamp(), "utf8");
  const result = install({ PATCHBAY_SECRETS_PREBUILT: join(root, "absent") });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(identity(installed()), earlier);
  assert.equal(readFileSync(stamp(), "utf8"), hash);
});

test("a changed source installs the new build and says the old secrets must be entered again", async () => {
  const oldBuild = cdhashOf(installed());
  const earlier = identity(installed());
  const hash = readFileSync(stamp(), "utf8");
  changeSource();
  const store = join(root, "old.json");
  writeFileSync(store, JSON.stringify({ STALE: { writer: FOREIGN_WRITER, data: Buffer.from("foreign").toString("base64") } }));
  const daemon = await startDaemon(installed(), data, ["--store", `file:${store}`, "--presence", "yes"]);
  let result;
  try {
    result = install({ PATCHBAY_SECRETS_PREBUILT: second, PATCHBAY_SECRETS_ACCEPT_UNREADABLE: "1" });
  } finally {
    await stopDaemon(daemon);
  }
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  const newBuild = cdhashOf(installed());
  assert.notEqual(newBuild, oldBuild);
  assert.match(result.stdout, /unreadable/);
  assert.match(result.stdout, /--projects a,b/);
  assert.match(result.stdout, /every project/);
  assert.ok(result.stdout.includes(newBuild.slice(0, 12)));
  assert.notEqual(identity(installed()).ino, earlier.ino);
  assert.notEqual(readFileSync(stamp(), "utf8"), hash);
  assert.ok(!existsSync(fresh()));
  assert.deepEqual(listing(join(binDir(), "previous")), [oldBuild.slice(0, 16)]);
  assert.deepEqual(listing(home), []);
});

test("a rebuild with the same cdhash installs without the notice", () => {
  const hash = readFileSync(stamp(), "utf8");
  changeSource();
  const result = install({ PATCHBAY_SECRETS_PREBUILT: second });
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stdout, /unreadable/);
  assert.notEqual(readFileSync(stamp(), "utf8"), hash);
});

test("a build that cannot be signed keeps the old program and its hash", () => {
  const earlier = identity(installed());
  const hash = readFileSync(stamp(), "utf8");
  changeSource();
  const result = install({ PATCHBAY_SECRETS_PREBUILT: join(root, "absent") });
  assert.notEqual(result.status, 0);
  assert.deepEqual(identity(installed()), earlier);
  assert.equal(readFileSync(stamp(), "utf8"), hash);
  assert.ok(!existsSync(fresh()));
});

test("an installed program whose cdhash cannot be read stays in place and nothing is updated", () => {
  const unsigned = join(root, "unsigned-bundle");
  cpSync(bundle(), unsigned, { recursive: true });
  writeFileSync(installed(), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  const earlier = identity(installed());
  const hash = readFileSync(stamp(), "utf8");
  changeSource();
  const result = install({ PATCHBAY_SECRETS_PREBUILT: second });
  assert.equal(result.status, 3, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /secrets: NOT updated: the code signature of the installed program .* cannot be read, so it stays in place with all its secrets/);
  assert.deepEqual(identity(installed()), earlier);
  assert.equal(readFileSync(stamp(), "utf8"), hash);
  assert.ok(!existsSync(fresh()));
  rmSync(bundle(), { recursive: true, force: true });
  cpSync(unsigned, bundle(), { recursive: true });
});

test("a bare program left by the earlier layout is compared, said to be another build and kept aside", () => {
  rmSync(bundle(), { recursive: true, force: true });
  rmSync(join(binDir(), "previous"), { recursive: true, force: true });
  cpSync(second, join(binDir(), "patchbay-secret"));
  const result = install({ PATCHBAY_SECRETS_PREBUILT: second });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /unreadable/);
  assert.deepEqual(listing(binDir()).sort(), ["Patchbay.app", "previous"]);
  assert.deepEqual(listing(join(binDir(), "previous", cdhashOf(second).slice(0, 16))).sort(), ["patchbay-secret", "unadopted"]);
  assert.equal(spawnSync("codesign", ["--verify", "--strict", bundle()]).status, 0);
});

test("without Herdr's icon the bundle is installed with no icon", async () => {
  changeSource();
  const store = join(root, "empty.json");
  writeFileSync(store, "{}");
  const daemon = await startDaemon(installed(), data, ["--store", `file:${store}`, "--presence", "yes"]);
  let result;
  try {
    result = install({ PATCHBAY_SECRETS_PREBUILT: second, PATCHBAY_SECRETS_ICON: join(root, "absent.icns") });
  } finally {
    await stopDaemon(daemon);
  }
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.equal(bundleInfo().CFBundleIconFile, undefined);
  assert.ok(!existsSync(join(bundle(), "Contents", "Resources")));
  assert.equal(spawnSync("codesign", ["--verify", "--strict", bundle()]).status, 0);
});

test("a data folder that does not exist is refused before anything is built", () => {
  const missing = join(root, "missing");
  const result = install({ PATCHBAY_SECRETS_DATA: missing });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /existing folder/);
  assert.ok(!existsSync(missing));
  assert.deepEqual(listing(home), []);
});

test("remove takes the program and its hash away, but only when told to while no issuer can say it holds nothing", () => {
  const refused = install({}, ["remove"]);
  assert.equal(refused.status, 3, refused.stdout + refused.stderr);
  assert.ok(existsSync(bundle()));
  const result = install({ PATCHBAY_SECRETS_REMOVE_ANYWAY: "1" }, ["remove"]);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(!existsSync(bundle()));
  assert.ok(!existsSync(binDir()));
  assert.ok(!existsSync(stamp()));
  assert.match(result.stdout, /keychain/);
  assert.deepEqual(listing(home), []);
});

test("with a data folder that is not the real one no launchctl runs at all, even without the no-launchd switch", () => {
  const other = join(root, "other-data");
  mkdirSync(other);
  const fakeBin = join(root, "fake-bin");
  mkdirSync(fakeBin);
  const marker = join(root, "launchctl-called");
  writeFileSync(join(fakeBin, "launchctl"), `#!/bin/sh\necho "$@" >> '${marker}'\n`, { mode: 0o755 });
  const env = installEnv({ PATCHBAY_SECRETS_DATA: other, PATCHBAY_SECRETS_REMOVE_ANYWAY: "1", PATH: `${fakeBin}:/usr/bin:/bin:/usr/sbin:/sbin` });
  delete env.PATCHBAY_SECRETS_NO_LAUNCHD;
  for (const args of [[], [], ["remove"]]) {
    const result = spawnSync("zsh", [SCRIPT, ...args], { env, encoding: "utf8", timeout: INSTALL_LIMIT_MS });
    assert.equal(result.status, 0, `${args.join(" ")}\n${result.stdout}\n${result.stderr}`);
  }
  assert.ok(!existsSync(marker), existsSync(marker) ? readFileSync(marker, "utf8") : "");
  assert.deepEqual(listing(home), []);
});

test("a data folder taken from HOME or HERDR_APP_HOME instead of the account's home installs nothing, removes no agent and calls no launchctl", () => {
  const fakeBin = join(root, "fake-bin-env");
  mkdirSync(fakeBin);
  const marker = join(root, "launchctl-env-called");
  writeFileSync(join(fakeBin, "launchctl"), `#!/bin/sh\necho "$@" >> '${marker}'\n`, { mode: 0o755 });
  const appHome = join(root, "custom-app");
  const viaApp = installEnv({ HERDR_APP_HOME: appHome, PATH: `${fakeBin}:/usr/bin:/bin:/usr/sbin:/sbin` });
  const viaHome = { ...viaApp };
  delete viaHome.HERDR_APP_HOME;
  for (const env of [viaApp, viaHome]) {
    delete env.PATCHBAY_SECRETS_DATA;
    delete env.PATCHBAY_SECRETS_NO_LAUNCHD;
    const result = spawnSync("zsh", [SCRIPT], { env, encoding: "utf8", timeout: INSTALL_LIMIT_MS });
    assert.equal(result.status, 1, `${result.stdout}\n${result.stderr}`);
    assert.match(result.stderr, /^secrets: the issuer runs only on .*a custom HERDR_APP_HOME is not supported, so nothing is installed\n$/);
  }
  assert.ok(!existsSync(marker), existsSync(marker) ? readFileSync(marker, "utf8") : "");
  assert.ok(!existsSync(appHome));
  assert.ok(!existsSync(join(home, ".config")));
  assert.ok(!existsSync(join(home, "Library")));
  assert.ok(!existsSync(join(home, ".local")));
  const agent = join(home, "Library", "LaunchAgents", "tech.patchbay.secret.plist");
  mkdirSync(join(home, "Library", "LaunchAgents"), { recursive: true });
  writeFileSync(agent, "kept");
  for (const env of [viaApp, viaHome]) {
    const removed = spawnSync("zsh", [SCRIPT, "remove"], { env, encoding: "utf8", timeout: INSTALL_LIMIT_MS });
    assert.equal(removed.status, 0, removed.stderr);
  }
  assert.equal(readFileSync(agent, "utf8"), "kept");
  assert.ok(!existsSync(marker), existsSync(marker) ? readFileSync(marker, "utf8") : "");
  rmSync(join(home, "Library"), { recursive: true, force: true });
});

test("the launchd agent runs the program's daemon on the data folder and stays alive", () => {
  const text = readFileSync(TEMPLATE, "utf8");
  const filled = join(root, "agent.plist");
  writeFileSync(filled, text.replaceAll("__PROGRAM__", "/p/patchbay-secret").replaceAll("__DATA__", "/d"));
  assert.equal(spawnSync("plutil", ["-lint", filled]).status, 0);
  const json = JSON.parse(spawnSync("plutil", ["-convert", "json", "-o", "-", filled], { encoding: "utf8" }).stdout);
  assert.deepEqual(json.ProgramArguments, ["/p/patchbay-secret", "daemon", "--data", "/d"]);
  assert.equal(json.Label, "tech.patchbay.secret");
  assert.equal(json.RunAtLoad, true);
  assert.equal(json.KeepAlive, true);
});
