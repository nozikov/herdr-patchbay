import { SYNC } from "./sync.js";

const SES = /^ses_[A-Za-z0-9]+$/;

export const find = String.raw`
pid="$1"; cwd="$2"
argv=$(ps -o command= -p "$pid" 2>/dev/null)
sid=$(printf '%s' "$argv" | awk '{for(i=1;i<=NF;i++){if($i=="-s"||$i=="--session"){print $(i+1);exit}if($i~/^(-s|--session)=/){sub(/^[^=]*=/,"",$i);print $i;exit}}}')
case "$sid" in ses_*) printf 'id:%s\n' "$sid"; exit 0;; esac
et=$(ps -o etime= -p "$pid" 2>/dev/null | tr -d ' ')
secs=$(printf '%s' "$et" | awk '{n=split($0,a,/[-:]/);s=0;if(n==4)s=a[1]*86400+a[2]*3600+a[3]*60+a[4];else for(i=1;i<=n;i++)s=s*60+a[i];print s+0}')
since=$(( ($(date +%s) - secs) * 1000 ))
db="$OPENCODE_DB"; [ -n "$db" ] || db="$HOME/.local/share/opencode/opencode.db"
safe=$(printf '%s' "$cwd" | sed "s/'/''/g")
tables=$(sqlite3 -readonly "$db" "SELECT name FROM sqlite_master WHERE type = 'table'" 2>/dev/null) || exit 0
has() { printf '%s\n' "$tables" | grep -qx "$1"; }
roots() { printf "SELECT id FROM %s WHERE parent_id IS NULL AND directory = '%s' AND time_updated >= %s" "$1" "$safe" "$since"; }
sql=""
has session_v2 && sql=$(roots session_v2)
if has session; then
  if [ -n "$sql" ]; then sql="$sql UNION $(roots session) AND id NOT IN (SELECT id FROM session_v2)"; else sql=$(roots session); fi
fi
[ -n "$sql" ] || exit 0
out=$(sqlite3 -readonly "$db" "$sql" 2>/dev/null) || exit 0
[ "$(printf '%s\n' "$out" | grep -c .)" = 1 ] && case "$out" in ses_*) printf 'id:%s\n' "$out";; esac
true`;

export async function resolve(found, run) {
  const text = String(found ?? "").trim();
  const sid = text.startsWith("id:") ? text.slice(3) : (text.split("/").pop() ?? "").replace(/\.jsonl$/, "");
  if (!SES.test(sid) || !run) return "";
  const r = await run("python3", ["-I", "-c", SYNC, sid]);
  const path = String(r?.stdout ?? "").trim();
  return path.startsWith("/") && path.endsWith(`${sid}.jsonl`) && !path.includes("\n") ? path : "";
}

export const continues = (argv) => (argv ?? []).slice(1).some((a) => a === "--continue" || a === "-c"
  || a === "--session" || a === "-s" || a === "--fork" || String(a).startsWith("--session="));

const LIST = String.raw`
import json, os, pathlib, sqlite3, sys
home = pathlib.Path.home()
db = os.environ.get("OPENCODE_DB") or str(home / ".local/share/opencode/opencode.db")
folder = os.environ.get("PATCHBAY_OPENCODE_LOGS") or str(home / ".local/share/patchbay/opencode-logs")
conn = sqlite3.connect(pathlib.Path(db).resolve().as_uri() + "?mode=ro", uri=True, timeout=1)
found = {}
present = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}
for table in [t for t in ("session_v2", "session") if t in present]:
    old = " AND id NOT IN (SELECT id FROM session_v2)" if table == "session" and "session_v2" in present else ""
    for r in conn.execute(
        "SELECT id, title, time_updated FROM " + table + " WHERE parent_id IS NULL AND directory = ? AND time_archived IS NULL" + old +
        " ORDER BY time_updated DESC LIMIT 12", (sys.argv[1],)):
        found.setdefault(r[0], r)
rows = sorted(found.values(), key=lambda r: r[2], reverse=True)[:12]
conn.close()
print(json.dumps([{"id": r[0], "path": folder + "/" + r[0] + ".jsonl", "title": r[1] or ""} for r in rows]))
`;

export function sessionChoices(text) {
  try {
    const rows = JSON.parse(text);
    return Array.isArray(rows) ? rows.filter((r) => r && SES.test(String(r.id))
      && typeof r.path === "string" && r.path.startsWith("/") && r.path.endsWith(`${r.id}.jsonl`) && typeof r.title === "string").slice(0, 12) : [];
  } catch { return []; }
}

export const choices = async (cwd, run) => sessionChoices((await run("python3", ["-I", "-c", LIST, cwd]))?.stdout ?? "");

export const forkOf = null;