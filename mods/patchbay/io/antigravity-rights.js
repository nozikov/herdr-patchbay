import * as fs from "fs/promises";
import { exec, home } from "herdr";
import { modeInProcessLog, settingsOpened } from "../lib/antigravity-wake.js";
import { readText } from "./data.js";

const LOOK_WAIT = { timeout: 5000 };
const LOG_NAME = /^cli-(\d{4})(\d\d)(\d\d)_(\d\d)(\d\d)(\d\d)\.log$/;

const folder = () => `${home()}/.gemini/antigravity-cli`;

function startedAt(name) {
  const [year, month, ...rest] = LOG_NAME.exec(name).slice(1).map(Number);
  return new Date(year, month - 1, ...rest).getTime();
}

async function logOfProcess(id, pid) {
  if (!pid) return null;
  const names = (await fs.readdir(`${folder()}/log`).catch(() => [])).filter((name) => LOG_NAME.test(name));
  if (!names.length) return null;
  const found = await exec("grep", ["-lwF", `process with pid ${pid}`, ...names.map((name) => `${folder()}/log/${name}`)], LOOK_WAIT).catch(() => null);
  const path = found?.stdout.split("\n").filter(Boolean).sort().at(-1);
  const text = path ? await readText(path) : null;
  return text?.includes(id) ? { text, since: startedAt(path.split("/").at(-1)) } : null;
}

export async function rightsOfProcess(agent, id, pid) {
  if (agent !== "antigravity") return null;
  const [log, history] = await Promise.all([logOfProcess(id, pid), readText(`${folder()}/history.jsonl`)]);
  return { mode: log ? modeInProcessLog(log.text) : null,
    settingsOpened: history === null || settingsOpened(history, { id, log: log?.text ?? "", since: log?.since ?? 0 }) };
}
