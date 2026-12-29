import { readFileSync, writeFileSync, renameSync, mkdirSync, copyFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export const NAME = "layout:patchbay";

export const SECTION = Object.freeze({
  "cmd-shift-f": "patchbay.find",
  "cmd-k": "patchbay.jump",
  "cmd-e": "patchbay.next",
  "cmd-[": "patchbay.back",
  "cmd-]": "patchbay.forward",
  "cmd-t": "patchbay.new-now",
  "cmd-n": "patchbay.new",
  "cmd-w": "tab.settle",
  "cmd-j": "patchbay.view",
  "cmd-,": "patchbay.settings",
  "cmd-shift-k": "patchbay.tasks",
  "cmd-shift-j": "patchbay.sessions",
  "cmd-.": "patchbay.side",
  "cmd-shift-.": "patchbay.side-new",
  "cmd-i": "patchbay.ideas",
  "cmd-g": "patchbay.git",
  "cmd-shift-h": "patchbay.history",
  "cmd-shift-a": "patchbay.theme",
  "cmd-shift-u": "patchbay-ports.open",
});

export function mergeKeys(keysJson, section) {
  return { ...keysJson, [NAME]: { ...section } };
}

export function removeKeys(keysJson) {
  if (!Object.hasOwn(keysJson, NAME)) return keysJson;
  const { [NAME]: _gone, ...rest } = keysJson;
  return rest;
}

export function formatKeys(keysJson, originalText) {
  const indent = /\n([ \t]+)\S/.exec(originalText)?.[1] ?? 2;
  return JSON.stringify(keysJson, null, indent) + (originalText.endsWith("\n") ? "\n" : "");
}

function write(path, text) {
  const tmp = `${path}.patchbay-tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, path);
}

function usageErrorOrNull(cmd, path, backupDir) {
  const good = ["merge", "remove", "check"].includes(cmd) && Boolean(path) && (cmd === "check" || Boolean(backupDir));
  return good ? null : "usage: keys.mjs merge <keys.json> <backup-dir> | remove <keys.json> <backup-dir> | check <keys.json>";
}

function runCommand(cmd, path, backupDir) {
  if (!existsSync(path)) {
    console.error(`keys: ${path} does not exist, left alone (Herdr writes its defaults there)`);
    return cmd === "check" ? 3 : 0;
  }
  const text = readFileSync(path, "utf8");
  let keys;
  try { keys = JSON.parse(text); } catch (e) {
    console.error(`keys: ${path} is not valid JSON, left alone: ${e.message}`);
    return 1;
  }
  if (!keys || typeof keys !== "object" || Array.isArray(keys)) {
    console.error(`keys: ${path} is not a JSON object, left alone`);
    return 1;
  }
  if (cmd === "check") return 0;
  if (cmd === "remove" && !Object.hasOwn(keys, NAME)) { console.log(`keys: no ${NAME} section, nothing to remove`); return 0; }
  const next = formatKeys(cmd === "merge" ? mergeKeys(keys, SECTION) : removeKeys(keys), text);
  if (next === text) { console.log(`keys: ${NAME} already in place`); return 0; }
  mkdirSync(backupDir, { recursive: true });
  copyFileSync(path, join(backupDir, "keys.json"));
  write(path, next);
  console.log(`keys: ${NAME} ${cmd === "merge" ? "written" : "removed"}`);
  return 0;
}

function main([cmd, path, backupDir]) {
  const wrong = usageErrorOrNull(cmd, path, backupDir);
  if (wrong === null) return runCommand(cmd, path, backupDir);
  console.error(wrong);
  return 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2));
