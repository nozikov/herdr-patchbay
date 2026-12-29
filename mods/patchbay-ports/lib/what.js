const VALUE_FLAGS = new Set([
  "-cp", "-classpath", "--class-path", "--module-path", "-p", "--module", "-m",
  "-r", "--require", "--import", "--loader", "-jar",
]);
const PROGRAM_VALUE_FLAGS = { postgres: new Set(["-D"]) };
const SUBCOMMAND_RUNNERS = new Set(["bun", "deno"]);
const WORD = /^[\w./@-]+$/;

const lastSegment = (path) => path.split("/").filter(Boolean).pop() ?? path;

export const isPython = (program) => program.toLowerCase().startsWith("python");

const isHintFlag = (arg, program) => arg === "-jar" || (arg === "-m" && isPython(program));

const takesValue = (arg, program) => VALUE_FLAGS.has(arg) || Boolean(PROGRAM_VALUE_FLAGS[program]?.has(arg));

const isArgFile = (arg, program) => program === "java" && arg.startsWith("@");

const isHint = (arg, program) => !arg.startsWith("-") && !isArgFile(arg, program) && WORD.test(arg);

function hintOf(rest, program) {
  for (let i = 0; i < rest.length; i += 1) {
    const arg = rest[i];
    if (isHintFlag(arg, program)) return { value: rest[i + 1], direct: true };
    if (takesValue(arg, program)) i += 1;
    else if (isHint(arg, program)) return { value: arg, direct: false };
  }
  return null;
}

const programIndex = (command, tokens) => tokens.findIndex((token) => lastSegment(token).startsWith(command));

const argsAfter = (tokens, at, program) => {
  const rest = tokens.slice(at + 1);
  return SUBCOMMAND_RUNNERS.has(program) && rest[0] === "run" ? rest.slice(1) : rest;
};

export function whatOf(command, args) {
  const tokens = (args ?? "").trim().split(/\s+/);
  const at = programIndex(command, tokens);
  if (at < 0) return command;
  const program = lastSegment(tokens[at]);
  const hint = hintOf(argsAfter(tokens, at, program), program);
  if (!hint?.value) return program;
  const name = lastSegment(hint.value);
  const isClass = !hint.direct && program === "java" && !hint.value.includes("/");
  return `${program} · ${isClass ? name.split(".").pop() : name}`;
}
