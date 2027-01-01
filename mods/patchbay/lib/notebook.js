export const NOTES_INDEX = "notes/index.md";
export const WORLD_NOTES = "notes/world.md";
export const NOTES_ARCHIVE = "notes/archive";
export const ARCHIVE_COPIES = `${NOTES_ARCHIVE}/copies`;
export const INDEX_MAX = 10000;
export const WORLD_MAX = 8000;
const UNNAMED_SHOWN = 10;

const charsIn = (text) => [...(text ?? "")].length;
const two = (n) => String(n).padStart(2, "0");

export function copyStamp(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;
}

export function notebookFaults({ index, world }) {
  const faults = [];
  if (!index?.trim()) faults.push({ file: NOTES_INDEX, chars: 0, max: INDEX_MAX });
  else if (charsIn(index) > INDEX_MAX) faults.push({ file: NOTES_INDEX, chars: charsIn(index), max: INDEX_MAX });
  if (charsIn(world) > WORLD_MAX) faults.push({ file: WORLD_NOTES, chars: charsIn(world), max: WORLD_MAX });
  return faults;
}

export const isTooBig = (faults) => faults.length > 0 && faults.every(({ chars }) => chars > 0);

const plain = (text) => String(text ?? "").replace(/\s+/g, " ").trim().toLowerCase();

export function unnamedStarts(sessions, worldId, { index, world }) {
  const workers = new Set(sessions.filter((s) => s.coordinates == null && s.program?.coordinator !== true).map((s) => s.id));
  const written = plain(`${index ?? ""}\n${world ?? ""}`);
  const names = sessions.filter((s) => !s.closed && !s.asleep && s.startedBy === worldId && workers.has(s.id) && !workers.has(s.startedFrom))
    .map((s) => String(s.name ?? "").replace(/\s+/g, " ").trim());
  return [...new Set(names)].filter((name) => name && !written.includes(plain(name))).slice(0, UNNAMED_SHOWN);
}
