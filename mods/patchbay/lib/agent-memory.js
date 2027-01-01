import { nameOf } from "./kept-flags.js";

const SETTINGS = "--settings";
const MEMORY_OFF = new Map([["claude", [SETTINGS, '{"autoMemoryEnabled": false}']]]);

const OWN_FOLDER = new Map([["claude", (home, cwd) => `${home}/.claude/projects/${cwd.replace(/[^A-Za-z0-9]/g, "-")}/memory`]]);
export const ownMemoryFolder = (agent, home, cwd) => (cwd && OWN_FOLDER.get(agent)?.(home, cwd)) || null;

export function memoryOffFlags(agent, argv) {
  return argv.some((word) => nameOf(String(word)) === SETTINGS) ? [] : [...MEMORY_OFF.get(agent) ?? []];
}
