const capital = (word) => word[0].toUpperCase() + word.slice(1);
const isFamily = (word) => /^[a-z]+$/.test(word ?? "");
const LONG_CONTEXT = "[1m]";

export function modelName(id) {
  if (!id) return null;
  const long = id.endsWith(LONG_CONTEXT), bare = long ? id.slice(0, -LONG_CONTEXT.length) : id;
  if (isFamily(bare)) return capital(bare) + (long ? " 1M" : "");
  const [maker, family, major, minor] = bare.split(/[-@]/);
  if (maker !== "claude" || !isFamily(family) || !/^\d+$/.test(major ?? "")) return id;
  return `${capital(family)} ${/^\d{1,2}$/.test(minor ?? "") ? `${major}.${minor}` : major}`;
}
