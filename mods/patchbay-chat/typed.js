const FENCE = /^\s*```[^`]*$/;
const HARD_BREAK = "  ";

export function typed(text) {
  const lines = String(text).split("\n");
  let inCode = false;
  return lines.map((line, i) => {
    const fence = FENCE.test(line);
    if (fence) inCode = !inCode;
    return !fence && !inCode && line && lines[i + 1] ? line + HARD_BREAK : line;
  }).join("\n");
}
