import { LIST_SQL, listedOf } from "../lib/history-antigravity.js";
import { antigravityDir } from "./data.js";
import { attempt } from "./history.js";

export const ANTIGRAVITY_TIMEOUT_MS = 3000;

const READ_WITHOUT_LEAVING_FILES = `
base="$1"
[ -f "$base" ] || exit 1
if [ -f "$base-wal" ] && [ -f "$base-shm" ]; then source="$base"; else source="$2"; fi
exec sqlite3 -readonly -json -cmd ".timeout 1000" "$source" "$3"`;

const closedBase = (path) => `file:${encodeURI(path).replaceAll("?", "%3F").replaceAll("#", "%23")}?immutable=1`;

export async function antigravityLogs(run) {
  const root = antigravityDir(), base = `${root}/conversation_summaries.db`;
  const r = await attempt(run, "sh", ["-c", READ_WITHOUT_LEAVING_FILES, "patchbay", base, closedBase(base), LIST_SQL], ANTIGRAVITY_TIMEOUT_MS);
  return r?.code === 0 ? listedOf(r.stdout, root) : [];
}
