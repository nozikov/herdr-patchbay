import * as fs from "fs/promises";
import { exec } from "herdr";
import { dataDir, dataFile, makePrivateFolders, readText } from "./data.js";

const FOR_THE_OWNER = "600";
const isJson = (text) => { try { JSON.parse(text); return true; } catch { return false; } };
const lockFiles = async (paths) => (await exec("chmod", [FOR_THE_OWNER, ...paths], { timeout: 5000 })).code === 0;
const WRITES_APART = 16;
let writes = Math.floor(Math.random() * WRITES_APART);
const spoiledFile = (file) => dataFile(`${file}.bad`);

export async function keepSpoiled(file, text) {
  try {
    await fs.writeFile(spoiledFile(file), text);
    await lockFiles([spoiledFile(file)]);
  } catch {}
  return spoiledFile(file);
}

async function lockAll(file) {
  try {
    await makePrivateFolders(dataDir());
    const mine = (await fs.readdir(dataDir())).filter((name) => name === file || name.startsWith(`${file}.`));
    if (mine.length) await lockFiles(mine.map(dataFile));
  } catch {}
}

export async function readSafeDoc(file, onSpoiled) {
  await fs.mkdir(dataDir(), { recursive: true });
  await lockAll(file);
  const text = await readText(dataFile(file));
  if (text === null && (await fs.readdir(dataDir())).includes(file)) throw new Error(`${file} is there but could not be read`);
  if (text === null || isJson(text)) return text;
  const copy = await keepSpoiled(file, text);
  onSpoiled?.(copy);
  return null;
}

export async function writeSafeDoc(file, text) {
  const path = dataFile(file), tmp = `${path}.${writes++ % WRITES_APART}.tmp`;
  try {
    await fs.mkdir(dataDir(), { recursive: true });
    await fs.writeFile(tmp, text);
    return await lockFiles([tmp]) && (await exec("mv", [tmp, path], { timeout: 5000 })).code === 0;
  } catch { return false; }
}
