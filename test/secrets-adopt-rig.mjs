import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { askLater, cli, cliLater, handoverSocketOf, listFileOf, nextAsk, startDaemon, stopDaemon } from "./secrets-rig.mjs";

export const WAITING = "presence-waiting";
const GO = "presence-go";
const WATCH_MS = 20;
const FOREIGN_WRITER = "00".repeat(20);
export const SCRIPT = 'console.log(process.env.KEY ?? "none");\n';

export const installedOf = (dir) => join(dir, "secrets", "bin", "Patchbay.app", "Contents", "MacOS", "patchbay-secret");

export function plainCopy(program, path) {
  mkdirSync(dirname(path), { recursive: true });
  copyFileSync(program, path);
  return path;
}

export function copyStore(from, to) {
  copyFileSync(from, to);
  if (existsSync(listFileOf(from))) copyFileSync(listFileOf(from), listFileOf(to));
}

export function watchPresence(folder, beforeGo = () => {}) {
  let count = 0;
  let answered = false;
  const timer = setInterval(() => {
    if (answered) {
      answered = existsSync(join(folder, GO));
      return;
    }
    if (!existsSync(join(folder, WAITING))) return;
    count += 1;
    beforeGo(count);
    writeFileSync(join(folder, GO), "");
    answered = true;
  }, WATCH_MS);
  return { count: () => count, stop: () => clearInterval(timer) };
}

export async function seedStore(old, place, values) {
  writeFileSync(join(place.work, "print.mjs"), SCRIPT);
  const daemon = await startDaemon(old, place.data, ["--store", `file:${place.store}`, "--presence", "yes"]);
  try {
    const at = ["--data", place.data];
    assert.equal(cli(old, ["add", "TOKEN", "--value-stdin", "--projects", "alpha,beta", ...at], { input: values.token }).status, 0);
    assert.equal(cli(old, ["add", "KEY", "--value-stdin", ...at], { input: values.key }).status, 0);
    const pending = askLater(old, place.data, ["run", ...at, "--with", "KEY", "--", process.execPath, "print.mjs"], { cwd: place.work });
    const ask = await nextAsk(place.data);
    assert.equal(cli(old, ["answer", ask.id, "always", ...at]).status, 0);
    assert.equal((await pending.done).status, 0);
  } finally {
    await stopDaemon(daemon);
  }
  const entries = JSON.parse(readFileSync(place.store, "utf8"));
  entries.STALE = { writer: FOREIGN_WRITER, data: Buffer.from("foreign").toString("base64") };
  writeFileSync(place.store, JSON.stringify(entries));
}

export async function seedVariables(binary, place, secrets, variables) {
  const daemon = await startDaemon(binary, place.data, ["--store", `file:${place.store}`, "--presence", "yes"]);
  try {
    const at = ["--data", place.data];
    for (const [name, value] of secrets) assert.equal(cli(binary, ["add", name, "--value-stdin", ...at], { input: value }).status, 0);
    for (const [name, value] of variables) {
      const added = cli(binary, ["var-add", name, "--value-stdin", ...at], { input: value });
      assert.equal(added.status, 0, added.stderr);
    }
  } finally {
    await stopDaemon(daemon);
  }
}

const recordData = (value, grants = []) => Buffer.from(JSON.stringify({ v: 1, value, projects: [], grants })).toString("base64");

export function plantedStore(path, writer, value) {
  const grant = { id: "planted", name: "B", file: "/tmp/planted.sh", sha256: "0".repeat(64), project: null };
  writeFileSync(path, JSON.stringify({ A: { writer, data: recordData(value) }, B: { writer, data: recordData(value, [grant]) } }));
}

export function storeHolding(path, writer, names, value = "held-value") {
  const entries = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  for (const name of names) entries[name] = { writer, data: recordData(value) };
  writeFileSync(path, JSON.stringify(entries), { mode: 0o600 });
}

export function adoptArgs(scene, extra = []) {
  return ["adopt", "--from", scene.from, "--data", scene.data, "--store", `file:${scene.newStore}`, "--presence", "yes", "--lang", "en", ...extra];
}

export async function adoptWatched(binary, scene, extra = [], watched = scene.data, beforeGo = undefined) {
  const watch = watchPresence(watched, beforeGo);
  try {
    const result = await cliLater(binary, adoptArgs(scene, extra)).done;
    return { ...result, asked: watch.count() };
  } finally {
    watch.stop();
  }
}

export function journalOf(binary, data) {
  const shown = cli(binary, ["journal", "--data", data]);
  assert.equal(shown.status, 0, shown.stderr);
  return JSON.parse(shown.stdout).lines;
}

export const movedNames = (binary, data) => journalOf(binary, data).filter((line) => line.result === "moved").map((line) => line.name);

export const listedOf = (binary, data) => {
  const listed = cli(binary, ["list", "--data", data]);
  assert.equal(listed.status, 0, listed.stderr);
  return JSON.parse(listed.stdout).secrets;
};

export const shapeOf = (items) => items.map((item) => ({
  name: item.name, projects: item.projects, grants: item.grants.map((grant) => grant.id), unreadable: item.unreadable,
}));

export function bundleAt(program, data, infoPlist) {
  const bundle = join(data, "secrets", "bin", "new", "Patchbay.app");
  const inside = plainCopy(program, join(bundle, "Contents", "MacOS", "patchbay-secret"));
  copyFileSync(infoPlist, join(bundle, "Contents", "Info.plist"));
  const plist = cli("/usr/bin/plutil", ["-remove", "CFBundleIconFile", join(bundle, "Contents", "Info.plist")]);
  assert.equal(plist.status, 0, plist.stderr);
  const sign = cli("/usr/bin/codesign", ["-s", "-", "-o", "runtime", "--force", bundle]);
  assert.equal(sign.status, 0, sign.stderr);
  return inside;
}

export const handoverReady = (data) => existsSync(handoverSocketOf(data));
