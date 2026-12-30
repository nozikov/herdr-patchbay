import { ASK, FULL } from "./access.js";
import { CLAUDE_MODELS, CLAUDE_EFFORTS, agentFlags, hasEffort, modelLabel } from "./models.js";

const CODEX_EFFORTS = Object.freeze(["low", "medium", "high", "xhigh"]);
const CODEX_MENU_FIRST = 5;
const MODE = "--permission-mode";

const perms = (rows) => Object.freeze(rows.map(([id, argv]) => Object.freeze({ id, argv: Object.freeze(argv) })));

export const PERMS = Object.freeze({
  claude: perms([[FULL, ["--dangerously-skip-permissions"]], ["auto", [MODE, "auto"]],
    ["edits", [MODE, "acceptEdits"]], ["plan", [MODE, "plan"]], ["ask", [MODE, "manual"]]]),
  codex: perms([[FULL, ["--dangerously-bypass-approvals-and-sandbox"]], ["review", ["--approve-for-me"]],
    ["ask", ["-s", "workspace-write", "-a", "on-request"]], ["read", ["-s", "read-only"]]]),
});

const FULL_ACCESS = Object.freeze({
  opencode: ["--auto"], antigravity: ["--dangerously-skip-permissions"], hermes: ["--yolo"],
});

export function fullAccessFlags(agent) {
  if (hasLaunch(agent)) return [...PERMS[agent][0].argv];
  return typeof agent === "string" && Object.hasOwn(FULL_ACCESS, agent) ? [...FULL_ACCESS[agent]] : [];
}

export const hasLaunch = (agent) => typeof agent === "string" && Object.hasOwn(PERMS, agent);

const ASKS_NOTES = Object.freeze({ opencode: "new.access.never", pi: "new.access.never", antigravity: "new.access.own" });

export function accessNote(agent) {
  if (!agent || hasLaunch(agent)) return null;
  return Object.hasOwn(ASKS_NOTES, agent) ? ASKS_NOTES[agent] : "new.access.unknown";
}

export const CODEX_DEFAULTS_SCRIPT = `
cd "$HOME/.codex" 2>/dev/null || exit 0
[ -f config.toml ] && awk -F '[[:space:]]*=[[:space:]]*' '/^[[:space:]]*\\[/ { exit } $1 ~ /^model(_reasoning_effort)?$/ { print $1 "\\t" $2 }' config.toml
[ -f models_cache.json ] && { printf 'catalog\\t'; tr -d '\\n' < models_cache.json; echo; }
true`;

const saidUnder = (stdout, name) => String(stdout ?? "").split("\n").find((line) => line.startsWith(`${name}\t`))?.slice(name.length + 1) ?? "";
const bare = (value) => value.trim().replace(/^(["'])(.*?)\1.*$/, "$2") || null;

function catalogOf(json) {
  try {
    const { models } = JSON.parse(json);
    return Array.isArray(models) ? models.filter((m) => m && m.visibility !== "hide") : [];
  } catch { return []; }
}

const menuModel = (m) => ({
  id: m.slug, name: m.display_name || m.slug, defaultEffort: m.default_reasoning_level ?? null,
  efforts: (m.supported_reasoning_levels ?? []).flatMap((level) => level.effort || []),
});

export const parseCodexDefaults = (stdout) => ({
  model: bare(saidUnder(stdout, "model")),
  effort: bare(saidUnder(stdout, "model_reasoning_effort")),
  models: catalogOf(saidUnder(stdout, "catalog")).map(menuModel),
});

const text = (s) => (typeof s === "string" ? s.trim() : "");
const permOf = (agent, id) => PERMS[agent].find((p) => p.id === id) ?? PERMS[agent].find((p) => p.id === ASK);

function claudeChoice(pick, chat) {
  const model = pick.model || text(chat?.defaultModel);
  const effort = pick.effort || text(chat?.defaultEffort);
  return agentFlags("claude", { defaultModel: model, defaultEffort: hasEffort(model) ? effort : "" });
}

function codexChoice(pick) {
  return [...(pick.model ? ["-m", pick.model] : []), ...(pick.effort ? ["-c", `model_reasoning_effort="${pick.effort}"`] : [])];
}

export function launchFlags(agent, pick, chat) {
  if (!pick || !hasLaunch(agent)) return agentFlags(agent, chat);
  const choice = agent === "claude" ? claudeChoice(pick, chat) : codexChoice(pick);
  return [...permOf(agent, pick.perm).argv, ...choice];
}

const TALK_COMMANDS = ["patchbay-ask", "patchbay-report"];

export function talkFlags(agent, pick) {
  if (agent !== "claude" || permOf(agent, pick?.perm).id === FULL) return [];
  return ["--allowedTools", ...TALK_COMMANDS.map((command) => `Bash(${command} *)`)];
}

function claudeModelsView(pick, chat, known) {
  const own = text(chat?.defaultModel);
  const effective = pick.model || own;
  return {
    models: known.map((m) => ({ id: m.id, name: m.name })),
    ownModel: own ? modelLabel(known, own) : null,
    efforts: hasEffort(effective) ? [...CLAUDE_EFFORTS] : [],
    ownEffort: text(chat?.defaultEffort) || null,
  };
}

function codexModelsView(pick, codex) {
  const models = codex?.models ?? [];
  const effective = models.find((m) => m.id === (pick.model || codex?.model));
  const own = models.find((m) => m.id === codex?.model);
  return {
    models: models.filter((m, i) => i < CODEX_MENU_FIRST || m.id === codex?.model || m.id === pick.model)
      .map((m) => ({ id: m.id, name: m.name })),
    ownModel: own?.name ?? codex?.model ?? null,
    efforts: effective?.efforts?.length ? [...effective.efforts] : [...CODEX_EFFORTS],
    ownEffort: codex?.effort ?? null,
  };
}

const modelsView = (agent, pick, { chat, codex, claude }) => (agent === "claude" ? claudeModelsView(pick, chat, claude ?? CLAUDE_MODELS) : codexModelsView(pick, codex));

export function launchView(agent, pick, ctx) {
  if (!hasLaunch(agent)) return null;
  const p = pick ?? freshPick();
  return {
    perms: PERMS[agent].map((x) => ({ id: x.id, flag: x.argv.join(" ") })),
    perm: permOf(agent, p.perm).id,
    model: p.model ?? null,
    effort: p.effort ?? null,
    ...modelsView(agent, p, ctx),
  };
}

export function fitPick(agent, pick, ctx) {
  if (!hasLaunch(agent) || !pick?.effort) return pick;
  return modelsView(agent, pick, ctx).efforts.includes(pick.effort) ? pick : { ...pick, effort: null };
}

export const freshPick = (access = ASK) => ({ perm: access, model: null, effort: null });
