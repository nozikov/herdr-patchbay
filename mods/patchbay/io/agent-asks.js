import * as fs from "fs/promises";
import { exec, writeTextFile } from "herdr";
import { dataFile, makePrivateFolders, readText } from "./data.js";
import { terminalOfPid } from "../lib/coordinator-start.js";

export const ASK_NAME = /^\d{13}-\d+-[0-9a-f]{8}$/;
export const ANSWER_KEEP_MS = 120000;
export const asksDir = () => dataFile("agent-asks");
export const answersDir = () => dataFile("agent-answers");
const validName = (name) => typeof name === "string" && ASK_NAME.test(name);
const askPath = (name) => `${asksDir()}/${name}.json`;
const answerPath = (name) => `${answersDir()}/${name}.json`;

export async function askingTerminal(ask, terms) {
  const live = terms.filter((term) => !term.state || term.state === "live");
  if (ask.terminal && live.some((term) => term.address === ask.terminal)) return ask.terminal;
  try {
    const result = await exec("ps", ["-A", "-o", "pid=,ppid="]);
    return result.code === 0 ? terminalOfPid(result.stdout, live, ask.pid) : null;
  } catch { return null; }
}

export async function makeAskFolders() {
  try { await makePrivateFolders(asksDir(), answersDir()); } catch {}
}

async function jsonNames(dir) {
  try {
    return (await fs.readdir(dir)).filter((file) => file.endsWith(".json") && validName(file.slice(0, -5)))
      .map((file) => file.slice(0, -5)).sort();
  } catch { return []; }
}

export const askNames = () => jsonNames(asksDir());

export async function readAsk(name) {
  if (!validName(name)) return null;
  try {
    const ask = JSON.parse(await readText(askPath(name)));
    return ask && typeof ask === "object" && !Array.isArray(ask) ? ask : null;
  } catch { return null; }
}

async function removeFile(path) {
  try { await fs.unlink(path); return true; } catch { return false; }
}

export async function takeAsk(name) {
  if (!validName(name)) return false;
  try { return (await exec("rm", [askPath(name)], { timeout: 5000 })).code === 0; } catch { return false; }
}

export async function writeAnswer(name, answer) {
  if (!validName(name)) return false;
  const path = answerPath(name), tmp = `${path}.tmp`;
  try {
    await writeTextFile(tmp, JSON.stringify(answer), null);
    const r = await exec("mv", [tmp, path], { timeout: 5000 });
    if (r.code === 0) return true;
  } catch {}
  await removeFile(tmp);
  return false;
}

export async function removeOldAnswers(now) {
  for (const name of await jsonNames(answersDir())) {
    if (now - Number(name.split("-")[0]) > ANSWER_KEEP_MS) await removeFile(answerPath(name));
  }
}
