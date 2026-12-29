import { exec } from "herdr";
import { PERMITS_FILE } from "../lib/coordinator-permits.js";

const WRITTEN_COPY = `${PERMITS_FILE}.patchbay`;

const SCRIPT = `set -e
dir=$1
notes=$2
notes_text=$3
stale=$4
permits=$5
written=$6
shift 6
mkdir -p "$dir"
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
  printf '%s' "$text" > "$dir/$name"
  [ "$name" != "$permits" ] || printf '%s' "$text" > "$dir/$written"
done
[ -e "$dir/$notes" ] || printf '%s' "$notes_text" > "$dir/$notes"
if [ -n "$stale" ] && cmp -s "$dir/$stale" "$dir/$written"; then rm "$dir/$stale" "$dir/$written"; fi`;

function outcomeOf(r) {
  const stderr = String(r?.stderr ?? "").trim();
  const stdout = String(r?.stdout ?? "").trim();
  if (r?.code !== 0) return { ok: false, error: stderr || stdout || `exit ${r?.code}` };
  return stdout.includes("kept") ? { ok: true, kept: true } : { ok: true };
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
