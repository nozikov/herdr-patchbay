import * as fs from "fs/promises";
import { exec, home } from "herdr";
import { processStartMs } from "../lib/binding.js";
import { parseInstalls, parseLook, plainVersion, runningVersion, serializeInstalls, withInstall } from "../lib/cli-version.js";
import { dataDir, dataFile, readText } from "./data.js";

const LOOK_TIMEOUT_MS = 10000;
const ASK_TIMEOUT_MS = 5000;
const INSTALLS = "cli-versions.json";
const TELLS_ITS_VERSION = new Set(["antigravity"]);

export const LOOK = `
launchers=$1
shift
changed() { stat -c %Z "$1" 2>/dev/null || stat -f %c "$1"; }
program() {
  exe=$(readlink "/proc/$1/exe" 2>/dev/null) || exe=$(lsof -nP -a -p "$1" -d txt -Fn 2>/dev/null | sed -n 's/^n//p' | sed -n 1p)
  case \${exe##*/} in
    node|bun)
      words=$(ps -ww -o args= -p "$1")
      script=$(printf '%s' "$words" | awk '{ print $2 }')
      [ -f "$script" ] || script=\${exe%/*}/$(printf '%s' "$words" | awk '{ print $1 }')
      exe=$(realpath "$script" 2>/dev/null) ;;
  esac
}
package() {
  folder=\${1%/*}
  while [ -n "$folder" ]; do
    if [ -f "$folder/package.json" ]; then
      version=$(sed -n 's/^ *"version": *"\\([^"]*\\)".*/\\1/p' "$folder/package.json" | sed -n 1p)
      [ -n "$version" ] && { place=$folder/package.json; return 0; }
    fi
    folder=\${folder%/*}
  done
  return 1
}
for pid in "$@"; do
  program "$pid"
  [ -n "$exe" ] || continue
  place= version=
  own=$exe
  case $exe in
    */versions/*)
      own=
      for link in "$launchers"/*; do
        [ -L "$link" ] || continue
        target=$(readlink "$link")
        case $target in "\${exe%%/versions/*}/versions/"*) place=$link version=\${target##*/versions/}; break ;; esac
      done ;;
  esac
  if [ -z "$place" ]; then
    now=$(printf '%s' "$exe" | sed 's|/\\.\\([^/]*\\)-[A-Za-z0-9]\\{8\\}/|/\\1/|g')
    package "$now" || { [ -f "$own" ] && place=$own; }
  fi
  [ -n "$place" ] || continue
  printf '%s\\t%s\\t%s\\t%s\\t%s\\t%s\\n' "$pid" "$(LC_ALL=C TZ=UTC0 ps -o lstart= -p "$pid")" "$exe" "$place" "$(changed "$place")" "$version"
done
true`;

async function lookAt(pids, timeout) {
  const r = await exec("sh", ["-c", LOOK, "patchbay", `${home()}/.local/bin`, ...pids.map(String)], { timeout }).catch(() => null);
  return r?.code === 0 ? parseLook(r.stdout, processStartMs) : [];
}

const told = new Map();

async function ownWord({ place, at }) {
  const known = told.get(place);
  if (known?.at === at) return known.version;
  const r = await exec(place, ["--version"], { timeout: ASK_TIMEOUT_MS }).catch(() => null);
  const version = r?.code === 0 ? plainVersion(r.stdout) : null;
  if (version) told.set(place, { at, version });
  return version;
}

async function saveInstalls(installs) {
  await fs.mkdir(dataDir(), { recursive: true });
  await fs.writeFile(dataFile(INSTALLS), serializeInstalls(installs));
}

export async function cliVersions(agents, timeout = LOOK_TIMEOUT_MS) {
  const agentOf = new Map(agents.filter(({ pid }) => Number.isInteger(pid)).map(({ pid, agent }) => [pid, agent]));
  if (!agentOf.size) return new Map();
  const looks = await lookAt([...agentOf.keys()], timeout);
  for (const look of looks) if (!look.version && TELLS_ITS_VERSION.has(agentOf.get(look.pid))) look.version = await ownWord(look);
  const before = parseInstalls(await readText(dataFile(INSTALLS)));
  const installs = looks.reduce(withInstall, before);
  if (installs !== before) await saveInstalls(installs).catch(() => {});
  return new Map(looks.map((look) => [look.pid, { running: runningVersion(installs, look), installed: look.version }]));
}
