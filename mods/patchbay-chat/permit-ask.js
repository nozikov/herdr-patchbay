import { say } from "./phrases.js";

const FILE_KEYS = new Set(["permit.edit", "permit.create", "permit.overwrite"]);

export function askOf(request, addr, wordsFor, T, id = null) {
  const told = (said) => { const w = wordsFor(said); return w ? say(T, w.key, w.params) : said; };
  const isFile = FILE_KEYS.has(wordsFor(request.title ?? "")?.key), aboveCode = isFile || wordsFor(request.title ?? "")?.key === "permit.tool";
  const why = request.why.length ? [request.why.join(" ")].map(told) : [];
  const detail = [...(aboveCode ? [] : request.about), ...why, ...(request.left ? [say(T, "permit.left", { left: request.left })] : [])];
  const code = [...(aboveCode ? request.about : []), ...(request.code ? request.code.split("\n") : [])];
  return {
    kind: "ask", id: id ?? `permit:${request.calls.join()}:${request.key}`, addr, permit: request, text: request.question,
    questions: [{ text: code[0] ?? request.question, header: request.title ? told(request.title) : null, code, detail, multi: false,
      options: request.options.map((o) => ({ label: told(o), about: "" })) }],
  };
}
