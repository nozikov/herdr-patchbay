export const find = `
pid="$1"
names() {
  if [ -d "/proc/$pid/fd" ]; then
    for p in $(echo "$1" | tr ',' ' '); do for d in /proc/$p/fd/*; do readlink "$d"; done; done 2>/dev/null
  else
    lsof -nP -p "$1" -Fn 2>/dev/null | sed -n 's/^n//p'
  fi
}
pick() {
  awk '/\\/rollout-.*\\.jsonl$/ { if (!r) r = $0 }
    /\\/thread-writer-locks\\/[^\\/]*\\.lock$/ { if (!l) l = $0 }
    END { if (r) print r; else if (l) { sub(/.*\\//, "", l); sub(/\\.lock$/, "", l); print "id:" l } }'
}
out=$(names "$pid" | pick)
[ -n "$out" ] && { echo "$out"; exit 0; }
kids=$(ps -axo pid=,ppid= 2>/dev/null | awk -v root="$pid" '{ kid[$2] = kid[$2] " " $1 }
  END { n = split(kid[root], q, " "); for (i = 1; i <= n; i++) { printf "%s%s", (i > 1 ? "," : ""), q[i]; m = split(kid[q[i]], c, " "); for (j = 1; j <= m; j++) q[++n] = c[j] } }')
[ -n "$kids" ] && names "$kids" | pick
true`;

export const logOf = `
for f in "\${CODEX_HOME:-$HOME/.codex}"/sessions/*/*/*/rollout-*-"$1".jsonl; do [ -f "$f" ] && { echo "$f"; exit 0; }; done
true`;

export const LIST_CODEX = String.raw`
import json, os, pathlib, sqlite3, sys
home = pathlib.Path(os.environ.get('CODEX_HOME') or pathlib.Path.home() / '.codex')
files = list(home.glob('state_[0-9]*.sqlite'))
files.sort(key=lambda p: int(p.stem.split('_')[-1]), reverse=True)
SHOWN, LOOKED = 12, 48
def forked(path):
    try:
        with open(path, encoding='utf-8') as f: line = json.loads(f.readline())
    except (OSError, ValueError): return False
    p = line.get('payload') if isinstance(line, dict) else None
    return isinstance(p, dict) and p.get('forked_from_id') is not None
rows = []
if files:
    db = sqlite3.connect(files[0].resolve().as_uri() + '?mode=ro', uri=True, timeout=1)
    try:
        for id, path, title in db.execute('SELECT id, rollout_path, title FROM threads WHERE cwd = ? AND archived = 0 ORDER BY updated_at DESC LIMIT ?', (sys.argv[1], LOOKED)):
            if len(rows) < SHOWN and pathlib.Path(path).is_file() and not forked(path):
                rows.append(dict(id=id, path=path, title=title))
    finally:
        db.close()
print(json.dumps(rows))
`;
export function sessionChoices(text) {
  try {
    const rows = JSON.parse(text);
    return Array.isArray(rows) ? rows.filter((r) => r && typeof r.id === 'string' && /^[a-zA-Z0-9_-]+$/.test(r.id)
      && typeof r.path === 'string' && r.path.startsWith('/') && r.path.endsWith(`${r.id}.jsonl`) && typeof r.title === 'string').slice(0, 12) : [];
  } catch { return []; }
}

export const LOOKUP_CODEX = String.raw`
import os, pathlib, sqlite3, sys
home = pathlib.Path(os.environ.get('CODEX_HOME') or pathlib.Path.home() / '.codex')
files = sorted(home.glob('state_[0-9]*.sqlite'), key=lambda p: int(p.stem.split('_')[-1]), reverse=True)
if files:
    db = sqlite3.connect(files[0].resolve().as_uri() + '?mode=ro', uri=True, timeout=1)
    try:
        row = db.execute('SELECT rollout_path FROM threads WHERE id = ?', (sys.argv[1],)).fetchone()
        if row and pathlib.Path(row[0]).is_file(): print(row[0])
    finally: db.close()
`;

export async function resolve(found, run) {
  if (!found.startsWith("id:")) return found;
  return (await run("python3", ["-I", "-c", LOOKUP_CODEX, found.slice(3)]))?.stdout?.trim() ?? "";
}

export const continues = (argv) => (argv ?? []).slice(1).some((a) => a === "resume" || a === "fork");

export const choices = async (cwd, run) => sessionChoices((await run("python3", ["-I", "-c", LIST_CODEX, cwd]))?.stdout ?? "");

export const FORK_CODEX = String.raw`
import calendar, json, os, pathlib, re, sqlite3, sys
home = pathlib.Path(os.environ.get('CODEX_HOME') or pathlib.Path.home() / '.codex')
parent, since, cwd = sys.argv[1], int(sys.argv[2]), sys.argv[3]
SECOND_MS = 1000
STAMP = re.compile(r'^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)(?:\.(\d+))?(?:Z|\+00:00)$')
def ms(v):
    m = STAMP.match(v) if isinstance(v, str) else None
    if not m: return None
    whole = calendar.timegm(tuple(int(x) for x in m.groups()[:6]))
    return whole * SECOND_MS + int((m.group(7) or '0').ljust(3, '0')[:3])
def created(id, path):
    try:
        with open(path, encoding='utf-8') as f: line = json.loads(f.readline())
    except (OSError, ValueError): return None
    if not isinstance(line, dict): return None
    p = line.get('payload')
    if line.get('type') != 'session_meta' or not isinstance(p, dict) or p.get('forked_from_id') != parent or p.get('id') != id: return None
    own = ms(p.get('timestamp'))
    return own if own is not None else ms(line.get('timestamp'))
files = sorted(home.glob('state_[0-9]*.sqlite'), key=lambda p: int(p.stem.split('_')[-1]), reverse=True)
if files:
    db = sqlite3.connect(files[0].resolve().as_uri() + '?mode=ro', uri=True, timeout=1)
    try:
        rows = db.execute('SELECT id, rollout_path FROM threads WHERE cwd = ? AND archived = 0 AND COALESCE(created_at_ms, created_at * 1000) >= ?', (cwd, since // SECOND_MS * SECOND_MS)).fetchall()
    finally: db.close()
    found = [(at, path) for at, path in ((created(id, path), path) for id, path in rows) if at is not None and at >= since]
    if found: print(min(found)[1])
`;

const forkPath = (text) => {
  const path = String(text ?? "").trim();
  return path.startsWith("/") && path.endsWith(".jsonl") && !path.includes("\n") ? path : "";
};

export const forkOf = async (parent, since, cwd, run) =>
  forkPath((await run("python3", ["-I", "-c", FORK_CODEX, String(parent), String(Math.floor(Number(since) || 0)), String(cwd ?? "")]))?.stdout);
