import { flag, nameOf, isWord, walk } from "../flags.js";
import { listOf, parse } from "../words.js";

const EFFORTS = ["low", "medium", "high", "xhigh"];
const MENU_FIRST_MODELS = 5;

export const defaultsScript = `
cd "$HOME/.codex" 2>/dev/null || exit 0
[ -f config.toml ] && awk -F '[[:space:]]*=[[:space:]]*' '/^[[:space:]]*\\[/ { exit } $1 ~ /^model(_reasoning_effort)?$/ { print $1 "\\t" $2 }' config.toml
[ -f models_cache.json ] && { printf 'catalog\\t'; tr -d '\\n' < models_cache.json; echo; }
true`;

const unquoted = (value) => String(value ?? "").trim().replace(/^(["'])(.*?)\1.*$/, "$2") || null;

function catalogModel({ slug, display_name: title, default_reasoning_level: usual, supported_reasoning_levels: levels }) {
  return { id: slug, label: title || slug, efforts: listOf(levels).map(({ effort }) => effort).filter(Boolean), defaultEffort: usual ?? null };
}

const inPicker = (model) => Boolean(model) && model.visibility !== "hide";

export function parseDefaults({ model, model_reasoning_effort: effort, catalog }) {
  const known = parse(catalog ?? "");
  return { model: unquoted(model), effort: unquoted(effort), models: known && listOf(known.models).filter(inPicker).map(catalogModel) };
}

function configSet(argv, key) {
  const settings = argv.filter((_, i) => ["-c", "--config"].includes(argv[i - 1])).map(String);
  return unquoted(settings.findLast((setting) => setting.startsWith(`${key}=`))?.slice(key.length + 1));
}

export function current(argv, meta, dflt) {
  const model = meta.model ?? flag(argv, "-m", "--model") ?? configSet(argv, "model") ?? dflt.model ?? null;
  const effort = meta.effort ?? configSet(argv, "model_reasoning_effort") ?? dflt.effort ?? null;
  const label = listOf(dflt.models).find((known) => known.id === model)?.label ?? null;
  return { agent: "codex", model, alias: null, label, effort };
}

export function menu(dflt, name, currentRow) {
  const shown = (dflt?.models ?? []).filter((m, i) => i < MENU_FIRST_MODELS || m.id === currentRow);
  return { agent: "codex", name,
    models: shown.map((m) => ({ id: m.id, name: m.label, efforts: m.efforts?.length ? m.efforts : EFFORTS,
      defaultEffort: m.defaultEffort ?? dflt?.effort ?? null })) };
}

const DROP = new Set(["-m", "--model"]);
const KEEP = new Set(["--search", "--full-auto", "--approve-for-me", "--dangerously-bypass-approvals-and-sandbox", "--oss", "--no-alt-screen"]);
const VALUE = new Set(["-c", "--config", "-p", "--profile", "-s", "--sandbox", "-a", "--ask-for-approval",
  "-C", "--cd", "--add-dir", "-i", "--image", "--enable", "--disable", "--local-provider"]);

const startsSession = (i, a) => i === 0 && (a === "resume" || a === "fork");
const setsModel = (a, v) => (a === "-c" || a === "--config") && /^(model|model_reasoning_effort)=/.test(v ?? "");

function valued(rest, i, out) {
  if (rest[i + 1] !== undefined) out.push(String(rest[i]), rest[i + 1]);
  return i + 2;
}

function step(rest, i, out) {
  const a = String(rest[i]);
  if (startsSession(i, a)) return isWord(rest, i + 1) ? i + 2 : i + 1;
  if (a === "--last") return i + 1;
  if (DROP.has(a) || setsModel(a, rest[i + 1])) return i + 2;
  if (VALUE.has(a)) return valued(rest, i, out);
  const bare = nameOf(a);
  if (!DROP.has(bare) && (VALUE.has(bare) || KEEP.has(a))) out.push(a);
  return i + 1;
}

export const keptFlags = (rest) => walk(rest, step);

export function argvOf(program, sessionId, pick, kept) {
  const a = [program, "resume", ...(kept ?? [])];
  const { model, effort } = pick ?? {};
  if (model) a.push("-m", model);
  if (effort) a.push("-c", `model_reasoning_effort="${effort}"`);
  return [...a, sessionId];
}
