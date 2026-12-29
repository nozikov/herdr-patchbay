import { adapterFor } from "./agents/index.js";

const foundByMachineAndFolder = new Map();
const MAX_SUGGESTIONS = 8;
const NO_WORDS_OF_ITS_OWN = { key: "slash.own" };
const foundIn = (stdout) => String(stdout ?? "").split("\n").filter(Boolean)
  .map((row) => row.split("\t")).map(([name, about]) => ({ name, ...(about ? { about } : NO_WORDS_OF_ITS_OWN) }));

async function commandsFound(scan, machine, cwd, run) {
  const k = `${machine ?? ""}|${cwd ?? ""}`;
  const kept = foundByMachineAndFolder.get(k);
  if (kept) return kept;
  try {
    const found = foundIn((await run(scan, cwd ?? "", machine))?.stdout);
    foundByMachineAndFolder.set(k, found);
    return found;
  } catch { return []; }
}

export async function commands(kind, machine, cwd, run) {
  const known = adapterFor(kind)?.slash;
  if (!known) return [];
  const list = known.names.map((name) => ({ name, key: `slash.${name}` }));
  if (!known.scan) return list;
  const mine = await commandsFound(known.scan, machine, cwd, run);
  const seen = new Set(list.map((c) => c.name));
  return [...list, ...mine.filter((c) => c.name && !seen.has(c.name) && seen.add(c.name))];
}

const COMMAND = /^\/([\w:.-]+)$/;
const MENU_WORD = /^[\w:-]+$/;
const wordOf = (text) => COMMAND.exec(text)?.[1] ?? null;

export const typing = (text) => (text === "/" ? "" : wordOf(text));

export function match(list, word) {
  const asked = word.toLowerCase();
  const byPlace = [[], []];
  for (const command of list) {
    const place = command.name.toLowerCase().indexOf(asked);
    if (place >= 0) byPlace[Math.min(place, 1)].push(command);
  }
  return byPlace.flat().slice(0, MAX_SUGGESTIONS);
}

export const isCommand = (kind, text) => Boolean(adapterFor(kind)?.slash) && wordOf(String(text ?? "").trim().split(/\s/)[0]) !== null;

export function opensMenu(kind, text) {
  const known = adapterFor(kind)?.slash, word = wordOf(String(text).trim());
  if (!known || !word || !MENU_WORD.test(word)) return null;
  const meant = known.menus.has(word) ? word : known.names.find((name) => name.startsWith(word));
  return known.menus.has(meant) ? meant : null;
}
