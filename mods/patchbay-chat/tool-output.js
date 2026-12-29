import { parse, listOf } from "./agents/words.js";

const LINES_SHOWN = 8, LINE_CHARS = 160, PARTS_SHOWN = 8;
const ESCAPE = String.fromCharCode(27);
const TERMINAL_COLOUR = new RegExp(`${ESCAPE}\\[[0-9;?]*[A-Za-z]`, "g");
const HALF_AN_ESCAPE = /\\[^"]{0,5}$/;
const WORDS_IN_A_CUT_LINE = /"(?:content|text|output)":"((?:[^"\\]|\\.)*)/;

const wordsOfParts = (parts) => parts.map((part) => part?.text ?? "").join("\n");

function ofMessage(content, call) {
  const results = listOf(content).filter((block) => block?.type === "tool_result");
  const said = (results.find((block) => block.tool_use_id === call) ?? results[0])?.content;
  return Array.isArray(said) ? wordsOfParts(said) : said;
}

function ofPayload(output) {
  if (typeof output !== "object" || output === null) return output === undefined ? undefined : String(output);
  const said = Array.isArray(output) ? output : output.output ?? output.content;
  return Array.isArray(said) ? wordsOfParts(said) : String(said ?? JSON.stringify(output));
}

function ofCutLine(line) {
  const said = WORDS_IN_A_CUT_LINE.exec(line)?.[1];
  return said === undefined ? undefined : parse(`"${said.replace(HALF_AN_ESCAPE, "")}"`) ?? said;
}

function wordsIn(line, call) {
  const record = parse(line);
  if (!record) return ofCutLine(line);
  const said = ofMessage(record.message?.content, call);
  return typeof said === "string" ? said : ofPayload(record.payload?.output);
}

function firstLines(text) {
  const lines = String(text).replace(TERMINAL_COLOUR, "").split("\n"), more = lines.length - LINES_SHOWN;
  const shown = lines.slice(0, LINES_SHOWN).map((line) => (line.length > LINE_CHARS ? `${line.slice(0, LINE_CHARS - 1)}…` : line));
  const written = shown.findIndex((line) => line.trim());
  if (written < 0) return { key: "tool.none" };
  const words = shown.slice(written).join("\n").trimEnd();
  return more > 0 ? { key: "tool.outMore", params: { text: words, n: more } } : { key: "tool.out", params: { text: words } };
}

function inBlocks({ texts, commands }) {
  if (texts.length < 2) return firstLines(texts[0] ?? "");
  const fits = texts.length <= PARTS_SHOWN;
  const blocks = fits ? texts : [...texts.slice(0, PARTS_SHOWN - 1), texts.slice(PARTS_SHOWN - 1).join("\n")];
  return { parts: blocks.map(firstLines), commands: commands && fits };
}

export function resultText(line, call, outputs = null) {
  const own = outputs?.(line);
  if (own) return inBlocks(own);
  const words = wordsIn(line, call);
  return words === undefined ? null : firstLines(words);
}
