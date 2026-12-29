export function duplicateNames(names) {
  const seen = new Set();
  const twice = new Set();
  for (const n of names) (seen.has(n) ? twice : seen).add(n);
  return [...twice];
}

export function missingPictures(expected, files) {
  const have = new Set(files);
  return expected.filter((n) => !have.has(`${n}.png`));
}

export function runVerdict(failedWithReasons, missingNames) {
  const named = new Set(failedWithReasons.map(([name]) => name));
  const lines = [
    ...failedWithReasons.map(([name, reason]) => `  ${name}: ${reason.split("\n")[0]}`),
    ...missingNames.filter((name) => !named.has(name)).map((name) => `  ${name}: no PNG in the folder`),
  ];
  return { code: lines.length ? 1 : 0, lines };
}
