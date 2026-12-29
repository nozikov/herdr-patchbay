import { hc } from "herdr";
import { cutShort } from "../arrival.js";

export async function terminalNow(addr) {
  try { return { term: JSON.parse((await hc(["get", addr, "--json"]))?.stdout || "null"), late: false }; } catch (e) { return { term: null, late: cutShort(e) }; }
}

export const argvInFront = (term) => (term?.state === "live" ? term.foreground?.argv ?? null : null);

export const foregroundArgv = async (addr) => argvInFront((await terminalNow(addr)).term);
