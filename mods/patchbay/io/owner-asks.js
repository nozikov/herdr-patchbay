import * as fs from "fs/promises";
import { exec, writeTextFile } from "herdr";
import { dataDir, dataFile, readText } from "./data.js";

const FILE = "owner-asks.json";
const isJson = (text) => { try { JSON.parse(text); return true; } catch { return false; } };

export async function readOwnerAsks() {
  const text = await readText(dataFile(FILE));
  if (text === null && (await fs.readdir(dataDir())).includes(FILE)) throw new Error("the list of questions is there but could not be read");
  if (text === null || isJson(text)) return text;
  try { await fs.writeFile(dataFile(`${FILE}.bad`), text); } catch {}
  return null;
}

export async function writeOwnerAsks(text) {
  const path = dataFile(FILE), tmp = `${path}.tmp`;
  try {
    await fs.mkdir(dataDir(), { recursive: true });
    await writeTextFile(tmp, text, null);
    return (await exec("mv", [tmp, path], { timeout: 5000 })).code === 0;
  } catch { return false; }
}
