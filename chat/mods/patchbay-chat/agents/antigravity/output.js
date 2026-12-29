import { parse } from "../words.js";

const TIMES_AND_SUCCESS = /^Created At: [^\n]*\nCompleted At: [^\n]*\n(?:Command exited with code 0\.\s*Command output:\n)?/;

export function outputs(line) {
  const { step_index: step, content } = parse(line) ?? {};
  if (!Number.isInteger(step) || typeof content !== "string") return null;
  return { texts: [content.replaceAll("\r", "").replace(TIMES_AND_SUCCESS, "")], commands: false };
}
