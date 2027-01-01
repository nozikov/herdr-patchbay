import { exec } from "herdr";
import { ARCHIVE_COPIES, NOTES_INDEX, WORLD_NOTES } from "../lib/notebook.js";
import { parseMoved, serializeMoved, withMoved } from "../lib/notebooks-moved.js";
import { dataFile, readText } from "./data.js";
import { saveDocFile } from "./doc-save.js";

const COPY = `set -e
cd "$1"
copies=$2
stamp=$3
shift 3
mkdir -p "$copies"
for note in "$@"; do
  [ -e "$note" ] || continue
  copy="$copies/$stamp-\${note##*/}"
  cp "$note" "$copy.new"
  cmp -s "$note" "$copy.new"
  mv -f "$copy.new" "$copy"
done`;

export async function copyNotebook(folder, stamp) {
  try {
    const r = await exec("sh", ["-c", COPY, "sh", folder, ARCHIVE_COPIES, stamp, NOTES_INDEX, WORLD_NOTES], { timeout: 10000 });
    return r?.code === 0 ? null : String(r?.stderr ?? "").trim() || `exit ${r?.code}`;
  } catch (e) { return String(e?.message ?? e); }
}

export async function readNotebook(folder) {
  const [index, world] = await Promise.all([NOTES_INDEX, WORLD_NOTES].map((note) => readText(`${folder}/${note}`)));
  return { index, world };
}

const MOVED = "notebooks.json";

export const readMoved = async () => parseMoved(await readText(dataFile(MOVED)));

export async function noteMoved(worldId, at) {
  const saved = await saveDocFile(dataFile(MOVED), { parse: parseMoved, serialize: serializeMoved }, (doc) => withMoved(doc, worldId, at))
    .catch((e) => ({ ok: false, error: String(e?.message ?? e) }));
  if (!saved.ok) console.log(`patchbay: the notebook of ${worldId} is split, and that could not be noted: ${saved.error}`);
}
