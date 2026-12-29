import { flag } from "../flags.js";

export const KNOWN_MODELS_SCRIPT = `
k="$HOME/.claude.json"
command -v jq >/dev/null && [ -f "$k" ] && jq -r '"known\\t\\(.additionalModelCostsCache // {} | keys | join(" "))"' "$k" 2>/dev/null
true`;

const MODEL_ROWS = Object.freeze([
  { family: "opus", id: "opus", builtIn: "claude-opus-5-6" },
  { family: "opus", id: "opus[1m]", builtIn: "claude-opus-5-6", wide: true },
  { family: "fable", id: null, builtIn: "claude-fable-5-2" },
  { family: "sonnet", id: "sonnet", builtIn: "claude-sonnet-5-6" },
  { family: "haiku", id: "haiku", builtIn: "claude-haiku-5-5" },
].map(Object.freeze));

export function modelVersion(id) {
  const m = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?(\[1m\])?$/.exec(String(id ?? ""));
  return m && { family: m[1], major: Number(m[2]), minor: Number(m[3] ?? 0), wide: Boolean(m[4]) };
}

export function versionName(id) {
  const v = modelVersion(id);
  if (!v) return null;
  const family = `${v.family[0].toUpperCase()}${v.family.slice(1)}`;
  return `${family} ${v.major}${v.minor ? `.${v.minor}` : ""}${v.wide ? " · 1M" : ""}`;
}

export function modelIdOf(name) {
  const m = /^([A-Z][a-z]+) (\d+)(?:\.(\d+))?$/.exec(String(name ?? ""));
  return m && `claude-${m[1].toLowerCase()}-${m[2]}${m[3] ? `-${m[3]}` : ""}`;
}

const byVersion = (a, b) => a.major - b.major || a.minor - b.minor;

function newestOf(family, known) {
  const own = known.filter((id) => modelVersion(id)?.family === family && !modelVersion(id).wide);
  return own.sort((a, b) => byVersion(modelVersion(b), modelVersion(a)))[0] ?? null;
}

export function claudeModels(known) {
  const ids = String(known ?? "").split(/\s+/);
  return MODEL_ROWS.map((r) => {
    const latest = `${newestOf(r.family, ids) ?? r.builtIn}${r.wide ? "[1m]" : ""}`;
    return { id: r.id ?? latest, name: versionName(latest), latest, effort: r.family !== "haiku" };
  });
}
const EFFORTS = ["low", "medium", "high", "xhigh", "max"];

export const defaultsScript = `
f="$HOME/.claude/settings.json"
command -v jq >/dev/null && [ -f "$f" ] && jq -r '"model\\t\\(.model // "")", "effort\\t\\(.effortLevel // "")", "per\\t\\(.modelSettings // {} | with_entries(.value |= (.effortLevel // null)) | tojson)", "envWindow\\t\\(.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW // "")", "disable1m\\t\\(.env.CLAUDE_CODE_DISABLE_1M_CONTEXT // "")", "compactWindow\\t\\(.autoCompactWindow // "")", "autoCompact\\t\\(.autoCompactEnabled)", "windows\\t\\(.modelSettings // {} | with_entries(.value |= (.autoCompactWindow // null)) | tojson)"' "$f" 2>/dev/null
${KNOWN_MODELS_SCRIPT}`;

const table = (json) => {
  try { return JSON.parse(json || "{}") ?? {}; } catch { return {}; }
};

export function parseDefaults(f) {
  return { model: f.model || null, effort: f.effort || null, per: table(f.per), models: claudeModels(f.known),
    envWindow: f.envWindow || null, compactWindow: f.compactWindow || null, modelWindows: table(f.windows),
    autoCompact: f.autoCompact !== "false", disable1m: /^(1|true)$/i.test(f.disable1m ?? "") };
}

const perEffort = (model, dflt) => (model ? dflt.per?.[model] ?? dflt.per?.[model.replace(/-\d+$/, "")] : null);

export function current(argv, meta, dflt) {
  const alias = meta.alias ?? flag(argv, "--model") ?? dflt.model ?? null;
  const effort = meta.effort ?? flag(argv, "--effort") ?? perEffort(meta.model, dflt) ?? dflt.effort ?? null;
  return { agent: "claude", model: meta.model ?? alias, alias, effort };
}

const isWide = (id) => String(id ?? "").endsWith("[1m]");
const reasoningOf = (m, dflt) => (m.effort === false
  ? { efforts: [], defaultEffort: null }
  : { efforts: EFFORTS, defaultEffort: dflt?.per?.[m.latest.replace(/\[1m\]$/, "")] ?? dflt?.effort ?? null });
const notInClaudesOwnPicker = (m) => isWide(m.latest);
const entry = (m, dflt) => ({ id: m.id, name: m.name, ...reasoningOf(m, dflt), ...(notInClaudesOwnPicker(m) ? { restarts: true } : {}) });

const modelsOf = (dflt) => dflt?.models ?? claudeModels();
const runningEntry = (id) => ({ id, name: versionName(id), latest: id, effort: modelVersion(id).family !== "haiku" });

export function menu(dflt, name, currentRow) {
  const models = modelsOf(dflt);
  const listed = !modelVersion(currentRow) || models.some((m) => m.id === currentRow);
  return { agent: "claude", name, models: (listed ? models : [...models, runningEntry(currentRow)]).map((m) => entry(m, dflt)) };
}

const sameVersion = (a, b) => versionName(a) === versionName(b);
const byAlias = (models, alias) => models.find((m) => m.id === alias || m.latest === alias || (alias === "fable" && modelVersion(m.latest).family === alias));

function runningId(c, started) {
  const family = modelVersion(started?.latest ?? c.alias)?.family;
  const widened = isWide(c.alias) && !isWide(c.model) && family === modelVersion(c.model).family;
  return widened ? `${c.model}[1m]` : c.model;
}

export function row(c, dflt) {
  if (!c) return null;
  const models = modelsOf(dflt);
  const started = byAlias(models, c.alias);
  if (!modelVersion(c.model)) return started?.id ?? c.model ?? null;
  const id = runningId(c, started);
  return models.find((m) => sameVersion(m.latest, id))?.id ?? id;
}
