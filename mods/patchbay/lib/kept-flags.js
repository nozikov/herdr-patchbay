const valueAt = (argv, i, names) => {
  const [name, ...rest] = String(argv[i]).split("=");
  if (!names.includes(name)) return undefined;
  return rest.length ? rest.join("=") : argv[i + 1];
};

export function flag(argv, ...names) {
  const values = argv.map((_, i) => valueAt(argv, i, names)).filter((value) => value !== undefined);
  return values.at(-1) ?? null;
}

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

export function without(words, valued, bare) {
  const out = [];
  for (let i = 0; i < words.length; i++) {
    const word = String(words[i]);
    if (valued.has(word)) i++;
    else if (!bare.has(word) && !valued.has(nameOf(word))) out.push(words[i]);
  }
  return out;
}

export function flagUnits(flags, withValue) {
  const units = [];
  for (let i = 0; i < flags.length; i++) units.push(withValue.has(flags[i]) ? [flags[i], flags[++i]] : [flags[i]]);
  return units;
}

export const unitKey = (unit) => JSON.stringify(unit);

export function withoutRepeats(flags, withValue) {
  const units = flagUnits(flags, withValue);
  const keys = units.map(unitKey);
  return units.filter((_, i) => keys.lastIndexOf(keys[i]) === i).flat();
}
