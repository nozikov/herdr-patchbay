import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

export const EXIT = { usage: 64, unavailable: 69, software: 70, refused: 77, notFound: 127 };
const WAIT_LIMIT_MS = 15000;
const POLL_MS = 50;
const RUN_LIMIT_MS = 20000;

export const socketOf = (dir) => join(dir, "secrets", "issuer.sock");
export const handoverSocketOf = (dir) => join(dir, "secrets", "handover.sock");
export const stagedProgramOf = (dir) => join(dir, "secrets", "bin", "new", "Patchbay.app", "Contents", "MacOS", "patchbay-secret");
export const asksOf = (dir) => join(dir, "secret-asks");
export const incomingOf = (dir) => join(dir, "secrets", "incoming");
export const listing = (dir) => (existsSync(dir) ? readdirSync(dir) : []);
export const tempDir = (prefix) => realpathSync(mkdtempSync(join(tmpdir(), prefix)));

const FAKE_HOME = tempDir("pbs-home-");
process.on("exit", () => rmSync(FAKE_HOME, { recursive: true, force: true }));

export const childEnv = (extra = {}) => ({
  ...process.env,
  HOME: FAKE_HOME,
  HERDR_APP_HOME: join(FAKE_HOME, "herdr"),
  PATH: `${dirname(process.execPath)}:/usr/bin:/bin`,
  LANG: "en_US.UTF-8",
  ...extra,
});

export async function waitFor(check, what = "a condition") {
  const end = Date.now() + WAIT_LIMIT_MS;
  while (!check()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await delay(POLL_MS);
  }
}

export async function startDaemon(program, dir, extra = []) {
  mkdirSync(dir, { recursive: true });
  const child = spawn(program, ["daemon", "--data", dir, ...extra], { env: childEnv(), stdio: ["ignore", "pipe", "pipe"] });
  let output = "";
  child.stdout.on("data", (chunk) => { output += chunk; });
  child.stderr.on("data", (chunk) => { output += chunk; });
  await waitFor(() => existsSync(socketOf(dir)) || child.exitCode !== null, "the daemon");
  assert.ok(existsSync(socketOf(dir)), output);
  return { child, output: () => output };
}

export async function stopDaemon(daemon) {
  const child = daemon?.child;
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise((resolve) => child.once("exit", resolve));
  child.kill("SIGTERM");
  await exited;
}

export function cli(program, args, options = {}) {
  return spawnSync(program, args, { encoding: "utf8", timeout: RUN_LIMIT_MS, env: childEnv(), ...options });
}

export function cliLater(program, args, options = {}) {
  const child = spawn(program, args, { env: childEnv(), stdio: ["ignore", "pipe", "pipe"], ...options });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => { stdout += chunk; });
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  const done = new Promise((resolve) => child.once("exit", (status) => resolve({ status, stdout, stderr })));
  return { child, done };
}

export function pollAsks(program, dir) {
  const polled = cli(program, ["asks", "--data", dir]);
  assert.equal(polled.status, 0, polled.stderr);
  return JSON.parse(polled.stdout).asks;
}

export function askLater(program, dir, args, options = {}) {
  pollAsks(program, dir);
  return cliLater(program, args, options);
}

export async function nextAsk(dir) {
  await waitFor(() => listing(asksOf(dir)).some((name) => name.endsWith(".json")), "an ask file");
  const file = listing(asksOf(dir)).find((name) => name.endsWith(".json"));
  return JSON.parse(readFileSync(join(asksOf(dir), file), "utf8"));
}

export function filesUnder(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return filesUnder(path);
    return statSync(path).isSocket() ? [] : [path];
  });
}


const MACHO_64 = 0xfeedfacf;
const LC_UUID = 0x1b;
const MACHO_HEADER_BYTES = 32;

function signed(path) {
  const sign = spawnSync("codesign", ["-s", "-", "-o", "runtime", "--force", path], { encoding: "utf8" });
  assert.equal(sign.status, 0, sign.stderr);
  return path;
}

export function otherBuild(program, path) {
  const bytes = readFileSync(program);
  assert.equal(bytes.readUInt32LE(0), MACHO_64);
  let offset = MACHO_HEADER_BYTES;
  for (let left = bytes.readUInt32LE(16); left > 0; left -= 1) {
    if (bytes.readUInt32LE(offset) === LC_UUID) bytes[offset + 8] ^= 0xff;
    offset += bytes.readUInt32LE(offset + 4);
  }
  writeFileSync(path, bytes, { mode: 0o755 });
  return signed(path);
}

export function signedCopy(program, path) {
  mkdirSync(dirname(path), { recursive: true });
  copyFileSync(program, path);
  return signed(path);
}

export function stagedCopy(program, dir) {
  return signedCopy(program, stagedProgramOf(dir));
}

export function routedTo(socket, dir) {
  mkdirSync(join(dir, "secrets"), { recursive: true });
  linkSync(socket, socketOf(dir));
  return dir;
}

export function cdhashOf(path) {
  const shown = spawnSync("codesign", ["-dvvv", path], { encoding: "utf8" }).stderr;
  return /^CDHash=([0-9a-f]+)$/m.exec(shown)?.[1];
}

const LIST_SUFFIX = ".vars";
const LIST_SLOTS = ["list-a", "list-b"];
const jsonFile = (path) => (existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {});
const writeJsonFile = (path, value) => writeFileSync(path, JSON.stringify(value), { mode: 0o600 });
const base64 = (value) => Buffer.from(typeof value === "string" ? value : JSON.stringify(value)).toString("base64");
const unbase64 = (entry) => JSON.parse(Buffer.from(entry.data, "base64").toString("utf8"));

export const varsScriptOf = (dir) => join(dir, "secrets", "vars.sh");
export const listFileOf = (store) => store + LIST_SUFFIX;

export function listOf(store) {
  const slots = jsonFile(listFileOf(store));
  const present = LIST_SLOTS.filter((slot) => slots[slot]);
  const items = present.map((slot) => ({ slot, item: unbase64(slots[slot]) }));
  const best = items.sort((a, b) => b.item.seq - a.item.seq)[0];
  return best ? { ...best, slots: present } : null;
}

export function overwriteList(store, json) {
  const slots = jsonFile(listFileOf(store));
  const { slot } = listOf(store);
  slots[slot] = { writer: slots[slot].writer, data: base64(json) };
  writeJsonFile(listFileOf(store), slots);
}

export function plantList(store, writer, bytes) {
  const planted = Object.fromEntries(LIST_SLOTS.map((slot) => [slot, { writer, data: base64(bytes) }]));
  writeJsonFile(listFileOf(store), planted);
}

export function overwriteSecret(store, name, json) {
  const entries = jsonFile(store);
  entries[name] = { writer: entries[name].writer, data: base64(json) };
  writeJsonFile(store, entries);
}

export function dropEntry(path, ...names) {
  const entries = jsonFile(path);
  for (const name of names) delete entries[name];
  writeJsonFile(path, entries);
}

export const dropList = (store) => dropEntry(listFileOf(store), ...LIST_SLOTS);
