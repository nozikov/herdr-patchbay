import "./stubs/hooks.mjs";
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseInstalls, parseLook, plainVersion, runningVersion, serializeInstalls, updateOf, versionInPath, withInstall } from "../lib/cli-version.js";
import { processStartMs } from "../lib/binding.js";

const { LOOK } = await import("../io/cli-version.js");
const root = realpathSync(mkdtempSync(join(tmpdir(), "pb-cli-")));
const children = [];
after(() => {
  for (const child of children) child.kill();
  rmSync(root, { recursive: true, force: true });
});

const SEEN_WITHIN_MS = 180000;
const SLEEP = 'setTimeout(() => {}, 600000); console.log("up");';

async function started(command, args) {
  const child = spawn(command, args, { stdio: ["ignore", "pipe", "ignore"] });
  children.push(child);
  await new Promise((resolve, reject) => {
    child.stdout.once("data", resolve);
    child.once("error", reject);
    child.once("exit", (code, signal) => { reject(new Error(`${command} ended before it was up: ${code ?? signal}`)); });
  });
  return child.pid;
}

function nodeCopiedTo(bin) {
  const original = realpathSync(process.execPath), libraries = join(dirname(original), "../lib");
  mkdirSync(bin, { recursive: true });
  copyFileSync(original, join(bin, "node"));
  chmodSync(join(bin, "node"), 0o755);
  const shared = existsSync(libraries) ? readdirSync(libraries).filter((name) => name.startsWith("libnode.")) : [];
  for (const name of shared) symlinkSync(join(libraries, name), join(bin, "../lib", name));
}

const looked = (...pids) => parseLook(execFileSync("sh", ["-c", LOOK, "patchbay", join(root, "bin"), ...pids.map(String)], { encoding: "utf8" }), processStartMs);

async function seen(pid) {
  for (const end = Date.now() + SEEN_WITHIN_MS; Date.now() < end;) {
    const [found] = looked(pid);
    if (found) return found;
    await new Promise((resolve) => { setTimeout(resolve, 100); });
  }
  return null;
}

function packageAt(folder, version) {
  mkdirSync(join(folder, "bin"), { recursive: true });
  writeFileSync(join(folder, "package.json"), JSON.stringify({ name: "agent", version }, null, 2));
  writeFileSync(join(folder, "bin/agent.js"), SLEEP);
}

test("the version is read from the path a program runs from, without build marks", () => {
  assert.equal(versionInPath("/h/.local/share/claude/versions/bundles/2.1.358@2e91.8c/claude.app/Contents/MacOS/claude"), "2.1.358");
  assert.equal(versionInPath("/h/.local/share/claude/versions/2.1.356"), "2.1.356");
  assert.equal(versionInPath("/h/.nvm/versions/node/v24.17.0/lib/node_modules/@openai/codex/bin/codex"), null);
  assert.equal(versionInPath("/opt/lib/node_modules/@openai/codex/bin/codex"), null);
  assert.deepEqual(["agy 1.6.6\n", "0.180.0-darwin-arm64", "none", null].map(plainVersion), ["1.6.6", "0.180.0", null, null]);
});

test("a program replaced in its place runs the version that stood there when it started; started before anything is known, its version is unknown", () => {
  const looks = [{ place: "/p", version: "1.0.0", at: 100 }, { place: "/p", version: "1.0.0", at: 150 }, { place: "/p", version: "1.1.0", at: 200 }, { place: "/p", version: null, at: 300 }];
  const installs = parseInstalls(serializeInstalls(looks.reduce(withInstall, {})));
  assert.equal(installs["/p"].length, 2);
  const at = (startedMs) => runningVersion(installs, { exe: "/p", place: "/p", started: startedMs });
  assert.deepEqual([at(50), at(120), at(250)], [null, "1.0.0", "1.1.0"]);
  assert.deepEqual([parseInstalls("broken"), parseInstalls(null)], [{}, {}]);
});

test("an update is offered only when both versions are known and differ", () => {
  assert.deepEqual(updateOf({ running: "1", installed: "2" }), { from: "1", to: "2" });
  for (const unknown of [null, { running: null, installed: "2" }, { running: "1", installed: null }, { running: "2", installed: "2" }]) assert.equal(updateOf(unknown), null);
});

test("a live process is found with its installed version: an npm package, also after npm moved the running one aside, and a versioned folder behind a link", async () => {
  const pkg = join(root, "lib/node_modules/agent");
  packageAt(pkg, "0.9.0");
  const pid = await started(process.execPath, [join(pkg, "bin/agent.js")]);
  const [before] = looked(pid);
  assert.deepEqual([before.pid, before.version, before.place], [pid, "0.9.0", join(pkg, "package.json")]);
  assert.ok(Math.abs(before.started - Date.now()) < 60000 && Math.abs(before.at - Date.now()) < 60000);

  const versions = join(root, "share/tool/versions");
  mkdirSync(versions, { recursive: true });
  mkdirSync(join(root, "bin"), { recursive: true });
  copyFileSync("/bin/sleep", join(versions, "2.0.1"));
  chmodSync(join(versions, "2.0.1"), 0o755);
  symlinkSync(join(versions, "2.0.2"), join(root, "bin/tool"));
  const old = spawn(join(versions, "2.0.1"), ["600"], { stdio: "ignore" });
  children.push(old);
  const linked = await seen(old.pid);
  assert.deepEqual([versionInPath(linked.exe), linked.version], ["2.0.1", "2.0.2"]);

  const aside = join(root, "lib/node_modules/.agent-Ab12Cd34");
  renameSync(pkg, aside);
  packageAt(pkg, "0.9.1");
  const moved = await started(process.execPath, [join(aside, "bin/agent.js")]);
  assert.deepEqual(looked(moved).map((x) => [x.version, x.place]), [["0.9.1", join(pkg, "package.json")]]);
});

test("a node program that renamed itself is found by the launcher of its name beside the node it runs on, under nvm too, whose folder of versions is not the program's", async () => {
  const pkg = join(root, "nvm/versions/node/v24.1.0/lib/node_modules/renamed"), bin = join(root, "nvm/versions/node/v24.1.0/bin");
  packageAt(pkg, "1.6.0");
  nodeCopiedTo(bin);
  writeFileSync(join(pkg, "bin/agent.js"), `process.title = "renamed";${SLEEP}`);
  symlinkSync(join(pkg, "bin/agent.js"), join(bin, "renamed"));
  const pid = await started(join(bin, "node"), [join(pkg, "bin/agent.js")]);
  assert.equal((await seen(pid))?.version, "1.6.0");
});

test("a program that dies before it is up fails the test at once instead of holding the run", async () => {
  await assert.rejects(started(process.execPath, ["-e", "process.exit(3)"]), /ended before it was up: 3/);
});

test("a process that is gone gives nothing", () => assert.deepEqual(looked(999999), []));
