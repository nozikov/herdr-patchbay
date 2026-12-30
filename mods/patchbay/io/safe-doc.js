import * as fs from "fs/promises";
import { exec } from "herdr";
import { dataDir, dataFile, readText } from "./data.js";

const isJson = (text) => { try { JSON.parse(text); return true; } catch { return false; } };

export async function readSafeDoc(file) {
  await fs.mkdir(dataDir(), { recursive: true });
  const text = await readText(dataFile(file));
  if (text === null && (await fs.readdir(dataDir())).includes(file)) throw new Error(`${file} is there but could not be read`);
  if (text === null || isJson(text)) return text;
  try { await fs.writeFile(dataFile(`${file}.bad`), text); } catch {}
  return null;
}

export async function writeSafeDoc(file, text) {
  const path = dataFile(file), tmp = `${path}.tmp`;
  try {
    await fs.mkdir(dataDir(), { recursive: true });
    await fs.writeFile(tmp, text);
    return (await exec("mv", [tmp, path], { timeout: 5000 })).code === 0;
  } catch { return false; }
}
