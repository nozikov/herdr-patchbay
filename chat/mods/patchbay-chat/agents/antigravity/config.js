import { flag } from "../flags.js";

const EFFORTS = Object.freeze(["none", "low", "medium", "high", "xhigh", "max"]);
const LEVEL_IN_ID = new RegExp(`^(.+)-(${EFFORTS.join("|")})$`);
const LEVEL_IN_NAME = /^(.+?)\s*\(([^()]+)\)$/;

export const defaultsScript = `
s="$HOME/.gemini/antigravity-cli/settings.json"
[ -f "$s" ] && { printf 'settings\\t'; tr -d '\\r\\n' < "$s"; echo; }
d="$HOME/.local/share/patchbay"; m="$d/antigravity-models.tsv"; tried="$d/antigravity-models.tried"
newer() { [ -n "$(find "$1" -mmin "-$2" 2>/dev/null)" ]; }
if ! newer "$m" 720 && ! newer "$tried" 10; then
  agy=$(command -v agy 2>/dev/null) || agy="$HOME/.local/bin/agy"
  mkdir -p "$d" && touch "$tried"
  if [ -x "$agy" ]; then
    "$agy" models 2>/dev/null </dev/null > "$m.$$"
    if grep -q "$(printf '\\t')" "$m.$$"; then mv "$m.$$" "$m"; else rm -f "$m.$$"; fi
  fi
fi
[ -f "$m" ] && { printf 'models\\t'; tr '\\n' '|' < "$m"; echo; }
true`;

const parseJson = (text) => { try { return JSON.parse(text) ?? {}; } catch { return {}; } };

export function splitModel(id) {
  const m = LEVEL_IN_ID.exec(String(id ?? ""));
  return m ? { model: m[1], effort: m[2] } : { model: id || null, effort: null };
}

function splitName(name) {
  const m = LEVEL_IN_NAME.exec(String(name ?? ""));
  const effort = m?.[2].toLowerCase();
  return m && EFFORTS.includes(effort) ? { name: m[1], effort } : { name: String(name ?? ""), effort: null };
}

function modelsOf(list) {
  const byId = new Map();
  for (const line of String(list ?? "").split("|")) {
    const [id, title] = line.split("\t");
    if (!id || !title) continue;
    const { model, effort } = splitModel(id);
    const known = byId.get(model) ?? { id: model, name: splitName(title).name, efforts: [], defaultEffort: null };
    if (effort) known.efforts.push(effort);
    byId.set(model, known);
  }
  return [...byId.values()].map((m) => ({ ...m, efforts: EFFORTS.filter((e) => m.efforts.includes(e)) }));
}

const idFromName = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

function chosen(title, models) {
  if (typeof title !== "string" || !title) return { model: null, effort: null };
  const { name, effort } = splitName(title);
  return { model: models.find((m) => m.name === name)?.id ?? idFromName(name), effort };
}

export function parseDefaults(f) {
  const models = modelsOf(f.models);
  return { ...chosen(parseJson(f.settings).model, models), models };
}

function fromFlags(argv) {
  const { model, effort } = splitModel(flag(argv, "--model"));
  return { model, effort: flag(argv, "--effort") ?? effort };
}

export function current(argv, meta, dflt) {
  const said = [meta, fromFlags(argv), dflt].find((x) => x.model) ?? {};
  return { agent: "antigravity", model: said.model ?? null, alias: null, effort: said.effort ?? null };
}

export const menu = (dflt, name) => ({ agent: "antigravity", name, models: dflt?.models ?? [] });

export const row = (c) => c?.model ?? null;

export const idOf = (pick) => [pick.model, pick.effort].filter(Boolean).join("-");

export async function switchModel(io, pick) {
  await io.send(`/model ${idOf(pick)}`);
  return { ok: true, meta: { model: pick.model, effort: pick.effort ?? null } };
}
