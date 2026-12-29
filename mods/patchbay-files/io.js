import { spaces, panes, focused, exec, window, shared } from "herdr";
import { marksFrom, PER_FOLDER } from "./lib.js";

const LISTED_MAX = PER_FOLDER + 1;
const UTF8_OUTPUT = "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false);";
const NOT_REPARSE_POINT = "-not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint)";
const REPARSE_POINT_NOT_LINK = "-not $_.LinkType";
const LINK_TARGET_EXISTS = "($_.Target -and [IO.Directory]::Exists(([IO.Path]::Combine([IO.Path]::GetDirectoryName($_.FullName), $_.Target[0]))))";
const PS_IS_FOLDER = `($_.PSIsContainer -and (${NOT_REPARSE_POINT} -or ${REPARSE_POINT_NOT_LINK} -or ${LINK_TARGET_EXISTS}))`;
const WIN_SCRIPT = `${UTF8_OUTPUT} & { param($p) @(Get-ChildItem -LiteralPath $p -Force -ErrorAction Stop | Where-Object Name -ne '.git' | Select-Object -First ${LISTED_MAX} | ForEach-Object { @{ name=$_.Name; dir=${PS_IS_FOLDER} } }) | ConvertTo-Json -Compress } '`;
const SH_KIND_NAME_PAIRS = `n=0; for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=\${p##*/}; [ "$name" = .git ] && continue; if [ -d "$p" ]; then kind=d; else kind=f; fi; printf "%s\\0%s\\0" "$kind" "$name"; n=$((n+1)); [ "$n" -gt ${PER_FOLDER} ] && break; done; test -d "$1"`;
const PS_SINGLE_QUOTES = /['‘’‚‛]/g;
const SH_MISSING = "cannot start sh: program not found";

async function windowsList(path, on) {
  const quoted = path.replace(PS_SINGLE_QUOTES, "$&$&");
  const r = await exec("powershell", ["-NoProfile", "-Command", `${WIN_SCRIPT}${quoted}'`], { on });
  if (r.code !== 0) throw new Error(r.stderr || "");
  const result = JSON.parse(r.stdout || "[]");
  return Array.isArray(result) ? result : [result];
}

async function shListOrNull(path, on) {
  let r;
  try { r = await exec("sh", ["-c", SH_KIND_NAME_PAIRS, "files", path], { on }); }
  catch (e) {
    if (on && String(e).includes(SH_MISSING)) return null;
    throw e;
  }
  if (r.code !== 0) throw new Error(r.stderr || "");
  const fields = r.stdout.split("\0"), out = [];
  for (let i = 0; i + 1 < fields.length; i += 2) {
    if (fields[i + 1]) out.push({ name: fields[i + 1], dir: fields[i] === "d" });
  }
  return out;
}

export async function directory(path, on) {
  if (!on && window()?.platform === "windows") return windowsList(path, on);
  return (await shListOrNull(path, on)) ?? windowsList(path, on);
}

export async function gitMarks(cwd, on, limit) {
  const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on }).catch(() => null);
  if (top?.code !== 0) return {};
  const status = await exec("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"], { cwd, on }).catch(() => null);
  return status?.code === 0 ? marksFrom(status.stdout, top.stdout, limit) : {};
}

function machineOf(f, space) {
  if (f?.pane !== null) return space?.machine ?? null;
  return f.terminal?.includes("/") ? f.terminal.split("/")[0] : null;
}

const CODE_MOD = "patchbay-code";
const CODE_TABS = "patchbay.code.tabs";

function codeEntry(space, f, pane) {
  if (pane?.mod !== CODE_MOD) return null;
  const registry = shared(CODE_TABS) ?? {};
  const byKey = registry[f?.pane];
  if (byKey?.root) return byKey;
  return Object.values(registry).find((e) => e?.tab != null && e.tab === f?.tab && e.space === space?.id) ?? null;
}

export function location() {
  const space = spaces().find(s => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const code = codeEntry(space, f, pane);
  if (code) return { cwd: code.root, on: code.on, space: space?.id, file: code.path };
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on: machineOf(f, space), space: space?.id };
}
export const key = () => { const { file: _file, ...where } = location(); return JSON.stringify(where); };
