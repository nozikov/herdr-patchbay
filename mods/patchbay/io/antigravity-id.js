import * as fs from "fs/promises";
import { exec, home } from "herdr";
import { antigravityIdOf, antigravitySessionArg } from "../lib/session-id.js";

const LOOKUP_TIMEOUT_MS = 5000;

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

const LOG_NAME = "transcript_full.jsonl";

export async function antigravityLog(id) {
  const folder = `${home()}/.gemini/antigravity-cli/brain/${id}/.system_generated/logs`;
  const names = await fs.readdir(folder).catch(() => []);
  return names.includes(LOG_NAME) ? `${folder}/${LOG_NAME}` : null;
}

export async function heldConversation(a) {
  if (String(a.address).includes("/")) return null;
  const r = await exec("sh", ["-c", find, "patchbay", String(a.pid)], { timeout: LOOKUP_TIMEOUT_MS });
  if (r.code !== 0) throw new Error(`conversation lookup ended with ${r.code}`);
  return antigravityIdOf(r.stdout);
}

const answers = new Map();
const momentOf = (term) => `${term.turn}|${term.status}`;
export const forgetAntigravityIds = () => answers.clear();

const UNKNOWN = Symbol("the lookup failed");

export async function antigravitySession(term, pid) {
  const before = answers.get(pid);
  if (before && before.at === momentOf(term)) return before.id;
  const held = await heldConversation({ address: term.address, pid }).catch(() => UNKNOWN);
  const found = held === UNKNOWN ? null : held;
  const id = found ?? before?.id ?? antigravitySessionArg(term.foreground?.argv);
  if (found || (held !== UNKNOWN && term.status !== "working")) answers.set(pid, { at: momentOf(term), id });
  return id;
}
