import { flag } from "../flags.js";

const EFFORTS = Object.freeze(["off", "minimal", "low", "medium", "high", "xhigh", "max"]);

export const defaultsScript = `
s="$HOME/.pi/agent/models-store.json"
[ -f "$s" ] && { printf 'store\\t'; tr -d '\\n' < "$s"; echo; }
c="$HOME/.pi/agent/settings.json"
[ -f "$c" ] && { printf 'settings\\t'; tr -d '\\n' < "$c"; echo; }
true`;

const parseJson = (text) => { try { return JSON.parse(text) ?? {}; } catch { return {}; } };

const effortsOf = (m) => {
  const map = m.thinkingLevelMap && typeof m.thinkingLevelMap === "object" ? m.thinkingLevelMap : null;
  if (map) return EFFORTS.filter((e) => map[e] != null);
  return m.reasoning === true ? EFFORTS : [];
};

const modelsOf = (store, per) => {
  const out = [];
  for (const [provider, group] of Object.entries(store)) {
    for (const m of Array.isArray(group?.models) ? group.models : []) {
      if (!m || typeof m.id !== "string" || !m.id) continue;
      out.push({ id: m.id, name: m.name ?? m.id, provider, efforts: effortsOf(m), defaultEffort: per?.[`${provider}/${m.id}`] ?? null });
    }
  }
  return out;
};

export function parseDefaults(f) {
  const settings = parseJson(f.settings);
  const models = modelsOf(parseJson(f.store), settings.modelThinkingLevels ?? {});
  return { model: settings.defaultModel ?? null, effort: settings.defaultThinkingLevel ?? null, models };
}

export function current(argv, meta, dflt) {
  const model = meta.model ?? flag(argv, "--model") ?? dflt.model ?? null;
  const effort = meta.effort ?? flag(argv, "--thinking") ?? dflt.effort ?? null;
  return { agent: "pi", model, alias: null, effort };
}

export function menu(dflt, name) {
  return { agent: "pi", name, models: dflt?.models ?? [] };
}

export const row = (c) => c?.model ?? null;

export async function switchModel(io, { model, effort }) {
  await io.send(`/model ${model}`);
  if (effort) await io.send(`/thinking ${effort}`);
  return { ok: true, meta: { model, effort: effort ?? null } };
}

export const efforts = EFFORTS;
