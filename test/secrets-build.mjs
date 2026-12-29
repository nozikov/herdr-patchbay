import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const PACKAGE = fileURLToPath(new URL("../secrets", import.meta.url));
const BUILD = join(PACKAGE, ".build");
const LOCK = join(BUILD, "node-tests.lock");
const OUT = join(BUILD, "node-tests");
const PROGRAM = join(OUT, "patchbay-secret");
const STAMP = join(OUT, "sources.sha256");
const PRODUCT = "patchbay-secret";
const STALE_LOCK_MS = 15 * 60 * 1000;
const LOCK_POLL_MS = 250;

function filesUnder(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      const path = join(dir, entry.name);
      return entry.isDirectory() ? filesUnder(path) : [path];
    });
}

function fingerprint() {
  const hash = createHash("sha256");
  for (const file of [join(PACKAGE, "Package.swift"), ...filesUnder(join(PACKAGE, "Sources"))]) {
    hash.update(relative(PACKAGE, file)).update("\0").update(readFileSync(file)).update("\0");
  }
  return hash.digest("hex");
}

function run(command, args) {
  const result = spawnSync(command, args, { encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(" ")} failed\n${result.error ?? ""}\n${result.stdout}\n${result.stderr}`);
  }
  return result.stdout;
}

function lockAge() {
  try {
    return Date.now() - statSync(LOCK).mtimeMs;
  } catch {
    return 0;
  }
}

function tryLock() {
  try {
    mkdirSync(LOCK);
    return true;
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    if (lockAge() > STALE_LOCK_MS) rmSync(LOCK, { recursive: true, force: true });
    return false;
  }
}

async function locked(body) {
  mkdirSync(BUILD, { recursive: true });
  while (!tryLock()) await delay(LOCK_POLL_MS);
  try {
    return body();
  } finally {
    rmSync(LOCK, { recursive: true, force: true });
  }
}

function upToDate(print) {
  return existsSync(PROGRAM) && existsSync(STAMP) && readFileSync(STAMP, "utf8") === print;
}

function buildAndSign(print) {
  const args = ["build", "--package-path", PACKAGE, "-c", "release"];
  run("swift", args);
  const bin = run("swift", [...args, "--show-bin-path"]).trim();
  mkdirSync(OUT, { recursive: true });
  const fresh = `${PROGRAM}.new`;
  copyFileSync(join(bin, PRODUCT), fresh);
  run("codesign", ["-s", "-", "-o", "runtime", "--force", fresh]);
  renameSync(fresh, PROGRAM);
  writeFileSync(STAMP, print);
}

let built = null;

export async function builtSecretProgram() {
  built ??= locked(() => {
    const print = fingerprint();
    if (!upToDate(print)) buildAndSign(print);
    return PROGRAM;
  });
  return built;
}
