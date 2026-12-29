const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const LOG_PATH = new RegExp(`^/.*/brain/(${UUID})/\\.system_generated/logs/transcript_full\\.jsonl$`);

export const find = `
pid="$1"
names() {
  if [ -d "/proc/$pid/fd" ]; then
    for d in "/proc/$pid/fd"/*; do readlink "$d"; done 2>/dev/null
  else
    lsof -nP -p "$pid" -Fn 2>/dev/null | sed -n 's/^n//p'
  fi
}
lock=$(names | grep '/presence/[0-9a-f-]*\\.lock$' | tail -n 1)
[ -n "$lock" ] || exit 0
id="\${lock##*/}"; id="\${id%.lock}"
log="\${lock%/presence/*}/brain/$id/.system_generated/logs/transcript_full.jsonl"
if [ -f "$log" ]; then echo "$log"; else echo pending; fi
true`;

export const resolve = async (found) => found;

const LIST = String.raw`
import json, pathlib, sqlite3, sys
root = pathlib.Path.home() / ".gemini/antigravity-cli"
SHOWN = 12
here = pathlib.Path(sys.argv[1]).as_uri()
base = root / "conversation_summaries.db"
held_open = all(base.with_name(base.name + end).exists() for end in ("-wal", "-shm"))
conn = sqlite3.connect(base.as_uri() + ("?mode=ro" if held_open else "?mode=ro&immutable=1"), uri=True, timeout=1)
rows = []
for id, title, folders in conn.execute(
    "SELECT conversation_id, title, workspace_uris FROM conversation_summaries "
    "WHERE parent_conversation_id = '' AND workspace_uris LIKE '%' || ? || '%' ORDER BY last_modified_time DESC", (json.dumps(here),)):
    log = root / "brain" / id / ".system_generated/logs/transcript_full.jsonl"
    if len(rows) < SHOWN and here in json.loads(folders) and log.is_file():
        rows.append({"id": id, "path": str(log), "title": title})
conn.close()
print(json.dumps(rows))
`;

export function sessionChoices(text) {
  try {
    const rows = JSON.parse(text);
    return rows.filter((r) => typeof r?.title === "string" && LOG_PATH.exec(r.path)?.[1] === r.id);
  } catch { return []; }
}

export const choices = async (cwd, run) => sessionChoices((await run("python3", ["-I", "-c", LIST, cwd]))?.stdout ?? "");
