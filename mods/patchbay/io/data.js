import * as fs from "fs/promises";
import { home, appHome, exec } from "herdr";
import { parseStore, storeIn, serializeStore } from "../lib/store.js";
import { parseTasks, serializeTasks } from "../lib/tasks-store.js";

export const claudeDir = () => `${home()}/.claude/projects`;
export const codexDir = () => `${home()}/.codex/sessions`;
export const piDir = () => `${home()}/.pi/agent/sessions`;
export const antigravityDir = () => `${home()}/.gemini/antigravity-cli`;
export const opencodeDb = () => `${home()}/.local/share/opencode/opencode.db`;
export const opencodeLogDir = () => `${home()}/.local/share/patchbay/opencode-logs`;
export const dataDir = () => `${appHome()}/data/patchbay`;
export const dataFile = (name) => `${dataDir()}/${name}`;

export async function makePrivateFolders(...paths) {
  for (const path of paths) await fs.mkdir(path, { recursive: true });
  await exec("chmod", ["700", ...paths], { timeout: 5000 });
}

export async function readText(path) {
  try { return await fs.readFile(path, "utf8"); } catch { return null; }
}

const STORE = "sessions.json";
const STORE_BAK = "sessions.json.bak";
const TASKS = "tasks.json";
const STORE_BAK_EVERY_MS = 300000;

async function storeFileMissing() {
  try { return !(await fs.exists(dataFile(STORE))); } catch { return false; }
}

export async function loadStore() {
  const store = await readStore();
  if (await storeFileMissing()) {
    try {
      await fs.mkdir(dataDir(), { recursive: true });
      await fs.writeFile(dataFile(STORE), serializeStore(store));
    } catch {}
  }
  return store;
}

export async function readStore() {
  const text = await readText(dataFile(STORE));
  return storeIn(text) ?? parseStore(null, await readText(dataFile(STORE_BAK)));
}

const backup = { at: null };

async function keepBackup(now) {
  if (backup.at !== null && now - backup.at < STORE_BAK_EVERY_MS) return;
  const onDisk = await readText(dataFile(STORE));
  if (storeIn(onDisk) === null) return;
  await fs.writeFile(dataFile(STORE_BAK), onDisk);
  backup.at = now;
}

export async function saveStore(store, now = Date.now()) {
  await fs.mkdir(dataDir(), { recursive: true });
  await keepBackup(now);
  await fs.writeFile(dataFile(STORE), serializeStore(store));
}

export async function readTasks() {
  return parseTasks(await readText(dataFile(TASKS)));
}

export async function writeTasks(snapshot) {
  await fs.mkdir(dataDir(), { recursive: true });
  await fs.writeFile(dataFile(TASKS), serializeTasks(snapshot));
}

const SCANNING_VERSION_LEFTOVERS = ["log-cache.json", "unzst.tmp", "debug-last-scan.json"];

export async function removeOldFiles() {
  for (const name of SCANNING_VERSION_LEFTOVERS) {
    try { if (await fs.exists(dataFile(name))) await fs.unlink(dataFile(name)); } catch {}
  }
}

const CLEAN_SLATES = "clean-slates.json";

export const readCleanSlates = () => readText(dataFile(CLEAN_SLATES));

export async function writeCleanSlates(text) {
  try {
    await fs.mkdir(dataDir(), { recursive: true });
    await fs.writeFile(dataFile(CLEAN_SLATES), text);
  } catch {}
}

export async function writeLoopErrors(text) {
  try {
    await fs.mkdir(dataDir(), { recursive: true });
    await fs.writeFile(dataFile("loop-errors.json"), text);
  } catch {}
}

export async function writePerf(text) {
  try {
    await fs.mkdir(dataDir(), { recursive: true });
    await fs.writeFile(dataFile("perf.json"), text);
  } catch {}
}

async function takeDebugFileOnce(name) {
  const f = dataFile(name);
  const text = await readText(f);
  if (text === null) return null;
  try { await fs.unlink(f); } catch { return null; }
  try { return JSON.parse(text); } catch { return null; }
}

export async function takeNarrowFake() {
  const v = await takeDebugFileOnce("narrow-fake.json");
  if (v?.clear === true) return { clear: true };
  return Number.isFinite(v?.width) ? { width: v.width } : null;
}

export async function takeSettingsTest() {
  const v = await takeDebugFileOnce("settings-test.json");
  const ok = Array.isArray(v?.path) && v.path.length > 0
    && v.path.every((p) => typeof p === "string" || (Number.isInteger(p) && p >= 0));
  return ok ? { path: v.path, value: v.value } : null;
}
