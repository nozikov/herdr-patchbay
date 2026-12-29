export const parse = (line) => { try { return JSON.parse(line); } catch { return null; } };
export const time = (stamp) => Date.parse(stamp ?? "") || 0;

export const listOf = (value) => (Array.isArray(value) ? value : []);
export const joined = (parts) => parts.filter(Boolean).join("\n\n");
export const countOf = (content, type) => listOf(content).filter((b) => b?.type === type).length;
export const textsIn = (content) => listOf(content).filter((b) => b?.type === "text" && typeof b.text === "string").map((b) => b.text);

const ATTRIBUTE = /([\w-]+)="([^"]*)"/g;
const HC_TAG_LINE = /^<hc(?:\s+[\w-]+="[^"]*")*\s*\/>$/;
const attributesOf = (tag) => Object.fromEntries([...tag.matchAll(ATTRIBUTE)].map(([, name, value]) => [name, value]));

export function tagOf(line) {
  const tag = line.trim();
  return HC_TAG_LINE.test(tag) ? attributesOf(tag) : null;
}
export const untagged = (text) => String(text).split("\n").filter((line) => !tagOf(line)).join("\n").trim();

const between = (text, name) => new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(text)?.[1].trim();

const CLI_TAGS = ["local-command-", "system-reminder", "bash-", "task-notification", "user-memory-input", "user-prompt-submit-hook", "command-message"].map((tag) => `<${tag}`);
const CLI_OPENINGS = [...CLI_TAGS, "Caveat: The messages below", "[Request interrupted"];

const PUT_IN_BY_PROGRAMS = [
  /<system-reminder>[\s\S]*?<\/system-reminder>/g,
  /<\/?pasted_content\b[^>]*>\n?/g,
  /<hc task="[^"]*"[^>]*>[\s\S]*?<\/hc>\n?/g,
  /<(herdr-[\w-]+)\b[^>]*>[\s\S]*?<\/\1\s*>\n?/g,
  /<herdr-[\w-]+\b[^>]*\/>\n?/g,
];
const WHOLE_ELEMENT = /^<([a-z][\w-]*)\b([^>]*)>([\s\S]*)<\/\1>$/;

function fromElement([, name, attributes, inside]) {
  const { from } = name === "hc" ? attributesOf(attributes) : {};
  return from ? { text: inside.trim(), from } : null;
}

export function cleanWords(text) {
  const words = untagged(text);
  const command = between(words, "command-name");
  if (command !== undefined) return { text: [command, between(words, "command-args")].filter(Boolean).join(" ") };
  if (CLI_OPENINGS.some((opening) => words.startsWith(opening))) return null;
  const own = PUT_IN_BY_PROGRAMS.reduce((rest, part) => rest.replace(part, ""), words).trim();
  const element = WHOLE_ELEMENT.exec(own);
  if (element) return fromElement(element);
  return own ? { text: own } : null;
}

const ASK_QUESTIONS_KEPT = 4, ASK_OPTIONS_KEPT = 9;
const askOption = (option) => ({ label: String(option?.label ?? option ?? ""), about: String(option?.description ?? ""), preview: option?.preview ?? null });

export const askQuestions = (questions) => listOf(questions).filter((q) => q?.question).slice(0, ASK_QUESTIONS_KEPT).map((q) => ({
  text: String(q.question),
  header: String(q.header ?? ""),
  multi: q.multiSelect === true,
  options: listOf(q.options).slice(0, ASK_OPTIONS_KEPT).map(askOption),
}));
