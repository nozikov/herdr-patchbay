const KB_IN_GB = 1024 * 1024;
export const LOW_KB = 30 * KB_IN_GB;

export const dfArgs = (path) => ["-k", path];

export function parseDf(answer) {
  if (answer?.code !== 0) return null;
  const line = String(answer.stdout ?? "").trim().split("\n").slice(1).pop() ?? "";
  const [, total, , free] = line.match(/\s(\d+)\s+(\d+)\s+(\d+)\s+\d+%/) ?? [];
  return total ? { totalKb: Number(total), freeKb: Number(free) } : null;
}

export const isLow = (space) => Boolean(space) && space.freeKb < LOW_KB;

export function lowStep(space, wasLow) {
  if (!space) return { low: Boolean(wasLow), warn: false };
  const low = isLow(space);
  return { low, warn: low && !wasLow };
}
