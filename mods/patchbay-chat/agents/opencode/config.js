import { flag } from "../flags.js";

export const defaultsScript = `
OC=$(command -v opencode 2>/dev/null)
[ -n "$OC" ] || OC=$(ls -t "$HOME"/.nvm/versions/node/*/bin/opencode 2>/dev/null | head -1)
[ -n "$OC" ] || OC=/opt/homebrew/bin/opencode
[ -x "$OC" ] || exit 0
PATH="\${OC%/*}:$PATH"; export PATH
c=$("$OC" api get /api/config 2>/dev/null)
[ -n "$c" ] && { printf 'config\\t'; printf '%s' "$c" | tr -d '\\n'; echo; }
a=$("$OC" api get /api/model 2>/dev/null)
[ -n "$a" ] && { printf 'catalog\\t'; printf '%s' "$a" | tr -d '\\n'; echo; }
m=$("$OC" models 2>/dev/null)
[ -n "$m" ] && { printf 'models\\t'; printf '%s' "$m" | paste -sd, -; }
true`;

const parseJson = (text) => { try { return JSON.parse(text) ?? {}; } catch { return {}; } };

function modelsOf(list) {
  const out = [];
  const seen = new Set();
  for (const id of String(list ?? "").split(",")) {
    const slash = id.indexOf("/");
    if (slash < 1 || slash === id.length - 1 || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name: id.slice(slash + 1), provider: id.slice(0, slash), efforts: [], defaultEffort: null });
  }
  return out;
}

export function parseDefaults(f) {
  const config = parseJson(f.config)?.data ?? {};
  const catalog = apiModels(parseJson(f.catalog)?.data);
  return { model: typeof config.model === "string" ? config.model : null, effort: null, models: catalog.length ? catalog : modelsOf(f.models) };
}

function apiModels(rows) {
  return (Array.isArray(rows) ? rows : []).filter((m) => typeof m.id === "string" && m.id && typeof m.providerID === "string" && m.providerID)
    .map((m) => ({ id: `${m.providerID}/${m.id}`, name: m.name ?? m.id, provider: m.providerID,
      efforts: (Array.isArray(m.variants) ? m.variants : []).map((v) => v.id).filter((id) => typeof id === "string" && id), defaultEffort: null }));
}

export function current(argv, meta, dflt) {
  const model = meta.model ?? flag(argv, "--model", "-m") ?? dflt.model ?? null;
  return { agent: "opencode", model, alias: null, effort: meta.effort ?? dflt.effort ?? null };
}

export function menu(dflt, name) {
  const models = [...(dflt?.models ?? [])].sort((a, b) => String(a.provider ?? "").localeCompare(String(b.provider ?? ""))
    || String(a.name ?? a.id).localeCompare(String(b.name ?? b.id)));
  return { agent: "opencode", name, models };
}

export const row = (c) => c?.model ?? null;
