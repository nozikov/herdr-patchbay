import { declarationRegex, isDeclaration, parseRg, rankHits, SEARCH } from "./lib/search.js";

const COMMON = ["--vimgrep", "--no-heading", "--max-count", "50", "-g", "!**/build/**", "-g", "!**/node_modules/**"];

const cap = (hits) => hits.slice(0, SEARCH.cap);

async function rg(exec, root, args, on) {
  try {
    const { code, stdout } = await exec("rg", [...COMMON, ...args, root], { on, timeout: SEARCH.timeout });
    return code === 0 ? parseRg(stdout, root) : [];
  } catch {
    return null;
  }
}

export async function findDeclarations(exec, root, word, fromPath, on) {
  const hits = await rg(exec, root, [declarationRegex(word)], on);
  return hits && cap(rankHits(hits, fromPath));
}

export async function findUsages(exec, root, word, on, fromPath = "") {
  const hits = await rg(exec, root, ["-w", word], on);
  return hits && cap(rankHits(hits.filter((hit) => !isDeclaration(hit, word)), fromPath));
}
