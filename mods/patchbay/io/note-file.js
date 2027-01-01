import * as fs from "fs/promises";
import { exec } from "herdr";
import { hold } from "../lib/hold.js";
import { dataDir, dataFile } from "./data.js";

const WRITE_HELD_MS = 15000;
const LOOP_ERRORS = "loop-errors.json";
const PERF = "perf.json";
const LEFT_BY_A_CUT_WRITE = /^(?:loop-errors|perf)\.json\.[0-9a-f-]+\.tmp$/;

const writers = {};
const waiting = new Map();

const randomHex = () => Math.floor(Math.random() * 0x100000000).toString(16);

async function replaceWhole(name, text) {
  const path = dataFile(name), tmp = `${path}.${Date.now().toString(16)}-${randomHex()}.tmp`;
  try {
    await fs.mkdir(dataDir(), { recursive: true });
    await fs.writeFile(tmp, text);
    if ((await exec("mv", ["-f", tmp, path], { timeout: 5000 })).code !== 0) await fs.unlink(tmp);
  } catch {
    await fs.unlink(tmp).catch(() => {});
  }
}

async function writeNewest(name, text) {
  waiting.set(name, text);
  const writing = hold(writers, name, WRITE_HELD_MS);
  if (!writing) return;
  try {
    while (waiting.has(name) && writing.held()) {
      const newest = waiting.get(name);
      waiting.delete(name);
      writing.longer(WRITE_HELD_MS);
      await replaceWhole(name, newest);
    }
  } finally { writing.free(); }
}

export const writeLoopErrors = (text) => writeNewest(LOOP_ERRORS, text);
export const writePerf = (text) => writeNewest(PERF, text);

export async function removeCutWrites() {
  const names = await fs.readdir(dataDir()).catch(() => []);
  for (const name of names.filter((n) => LEFT_BY_A_CUT_WRITE.test(n))) await fs.unlink(dataFile(name)).catch(() => {});
}
