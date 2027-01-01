import { nameOf } from "./kept-flags.js";

const SETTINGS = "--settings";
const MEMORY_OFF = new Map([["claude", [SETTINGS, '{"autoMemoryEnabled": false}']]]);

export function memoryOffFlags(agent, argv) {
  return argv.some((word) => nameOf(String(word)) === SETTINGS) ? [] : [...MEMORY_OFF.get(agent) ?? []];
}
