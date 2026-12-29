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

export const CLAUDE_MODELS = Object.freeze(claudeModels().map(Object.freeze));
export const modelLabel = (models, id) => models.find((m) => m.id === id)?.name ?? versionName(id) ?? id;

export function parseKnownModels(stdout) {
  const line = String(stdout ?? "").split("\n").find((l) => l.startsWith("known\t"));
  return claudeModels(line?.slice("known\t".length));
}
export const CLAUDE_EFFORTS = Object.freeze(["low", "medium", "high", "xhigh", "max"]);

const MODEL_ID = /^[A-Za-z0-9][A-Za-z0-9._:[\]-]*$/;
export const validModel = (s) => typeof s === "string" && MODEL_ID.test(s);

export const hasEffort = (model) => CLAUDE_MODELS.find((m) => m.id === model)?.effort !== false;

export function agentFlags(agent, chat) {
  if (agent !== "claude") return [];
  const model = typeof chat?.defaultModel === "string" ? chat.defaultModel.trim() : "";
  const effort = typeof chat?.defaultEffort === "string" ? chat.defaultEffort.trim() : "";
  const out = [];
  if (model && validModel(model)) out.push("--model", model);
  if (effort && CLAUDE_EFFORTS.includes(effort) && hasEffort(model)) out.push("--effort", effort);
  return out;
}

const NAME_FLAG = Object.freeze({ claude: "--name", pi: "--name" });
export const NEW_CONVERSATION = Object.freeze({ claude: "/clear", pi: "/new" });
const looksLikeFlag = (s) => s.startsWith("-");

export function newConversationOf(agent) {
  return typeof agent === "string" && Object.hasOwn(NEW_CONVERSATION, agent) ? NEW_CONVERSATION[agent] : null;
}

export function nameFlags(agent, name) {
  const flag = Object.hasOwn(NAME_FLAG, agent) ? NAME_FLAG[agent] : null;
  const value = typeof name === "string" ? name.trim() : "";
  return flag && value && !looksLikeFlag(value) ? [flag, value] : [];
}
