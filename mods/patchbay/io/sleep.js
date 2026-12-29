import { exec, hc, readTextFile } from "herdr";
import { dataFile } from "./data.js";

const SCREEN_LINES = "60";
const PROCESSES_TIMEOUT_MS = 5000;

export async function screenOf(address) {
  const r = await hc(["read", address, "--lines", SCREEN_LINES]).catch(() => null);
  return r?.code === 0 && typeof r.stdout === "string" ? r.stdout : null;
}

export async function processList() {
  const r = await exec("ps", ["-axo", "pid=,ppid=,args="], { timeout: PROCESSES_TIMEOUT_MS }).catch(() => null);
  return r?.code === 0 ? r.stdout : "";
}

export const hasChatDraft = async (id) => (await readTextFile(dataFile(`chat-drafts/${id}.json`)).catch(() => null)) !== null;
