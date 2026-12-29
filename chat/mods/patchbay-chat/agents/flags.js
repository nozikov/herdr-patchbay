const valueAt = (argv, i, names) => {
  const [name, ...rest] = String(argv[i]).split("=");
  if (!names.includes(name)) return undefined;
  return rest.length ? rest.join("=") : argv[i + 1];
};

export function flag(argv, ...names) {
  const values = argv.map((_, i) => valueAt(argv, i, names)).filter((value) => value !== undefined);
  return values.at(-1) ?? null;
}

export const programAt = (argv, program) =>
  argv.findIndex((a) => {
    const base = String(a).split("/").pop();
    return base === program || base === `${program}.js`;
  });

export const fields = (stdout) => Object.fromEntries([...String(stdout ?? "").matchAll(/^([^\t\n]+)\t(.*)$/gm)].map(([, key, value]) => [key, value]));

export const nameOf = (a) => (a.startsWith("--") && a.includes("=") ? a.slice(0, a.indexOf("=")) : a);
export const isWord = (rest, i) => rest[i] !== undefined && !String(rest[i]).startsWith("-");
export function walk(rest, step) {
  const out = [];
  for (let i = 0; i < rest.length;) i = step(rest, i, out);
  return out;
}

export function keptFlagsWith(rest, { setAgain, replaced, knownWithValue, knownBare }) {
  const out = [];
  for (let i = 0; i < rest.length; i++) {
    const a = String(rest[i]);
    if (replaced.has(a) || setAgain.has(nameOf(a))) continue;
    if (setAgain.has(a)) { if (isWord(rest, i + 1)) i++; continue; }
    if (knownWithValue.has(a)) { if (rest[i + 1] !== undefined) { out.push(a, rest[i + 1]); i++; } continue; }
    if (knownWithValue.has(nameOf(a)) || knownBare.has(a)) out.push(a);
  }
  return out;
}

export function argvWith(program, sessionId, pick, kept, flags) {
  const a = [program, ...(kept ?? [])];
  if (pick?.model) a.push("--model", pick.model);
  if (flags.effort && pick?.effort) a.push(flags.effort, pick.effort);
  return [...a, flags.resume, sessionId];
}
