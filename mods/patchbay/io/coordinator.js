import { exec } from "herdr";
import { PERMITS_FILE } from "../lib/coordinator-permits.js";
import { NOTES_ARCHIVE } from "../lib/notebook.js";

const WRITTEN_COPY = `${PERMITS_FILE}.patchbay`;
const CHANGED = "changed ";
const BEGAN = "began";

const SCRIPT = `set -e
dir=$1
notes=$2
notes_text=$3
stale=$4
permits=$5
written=$6
shift 6
fresh=
trap '[ -z "$fresh" ] || rm -f "$fresh"' EXIT
put() {
  fresh=$1.patchbay-new
  printf '%s' "$2" > "$fresh"
  mv -f "$fresh" "$1"
  fresh=
}
[ -e "$dir" ] || echo ${BEGAN}
mkdir -p "$dir/${NOTES_ARCHIVE}"
notes_dir=\${notes%/*}
[ "$notes_dir" = "$notes" ] || mkdir -p "$dir/$notes_dir"
while [ "$#" -gt 0 ]; do
  name=$1
  text=$2
  shift 2
  case $name in */*) mkdir -p "$dir/\${name%/*}" ;; esac
  if [ "$name" = "$permits" ] && [ -e "$dir/$name" ] && ! cmp -s "$dir/$name" "$dir/$written"; then
    printf '%s' "$text" | cmp -s - "$dir/$name" || { echo kept; continue; }
  fi
  if [ ! -e "$dir/$name" ]; then
    put "$dir/$name" "$text"
  elif ! printf '%s' "$text" | cmp -s - "$dir/$name"; then
    put "$dir/$name" "$text"
    echo "changed $name"
  fi
  [ "$name" != "$permits" ] || put "$dir/$written" "$text"
done
[ -e "$dir/$notes" ] || printf '%s' "$notes_text" > "$dir/$notes"
if [ -n "$stale" ] && cmp -s "$dir/$stale" "$dir/$written"; then rm "$dir/$stale" "$dir/$written"; fi`;

function outcomeOf(r) {
  const stderr = String(r?.stderr ?? "").trim();
  const stdout = String(r?.stdout ?? "").trim();
  const lines = stdout.split("\n");
  const names = lines.filter((line) => line.startsWith(CHANGED)).map((line) => line.slice(CHANGED.length));
  const changed = names.length ? { changed: names } : {};
  if (r?.code !== 0) return { ok: false, error: stderr || stdout || `exit ${r?.code}`, ...changed };
  return { ok: true, ...(lines.includes("kept") ? { kept: true } : {}), ...(lines.includes(BEGAN) ? { began: true } : {}), ...changed };
}

export async function writeCoordinatorFiles(folder, files, notes, stalePermits = "") {
  const pairs = Object.entries(files).flat();
  try {
    const r = await exec("sh", ["-c", SCRIPT, "sh", folder, notes.path, notes.text, stalePermits, PERMITS_FILE, WRITTEN_COPY, ...pairs], { timeout: 10000 });
    return outcomeOf(r);
  } catch (error) {
    return { ok: false, error: String(error?.message ?? error) };
  }
}
