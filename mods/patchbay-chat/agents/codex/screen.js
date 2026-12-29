const EMPTY_BOX_OR_PLACEHOLDER = /^\s*›(\s*|\s+Ask Codex to do anything)$/;
const BOX_LOOKED_AT = 15;
const lines = (text) => String(text ?? "").split("\n").map((l) => l.trimEnd());

export const quit = "/quit";

export function quiet(text) {
  const last = lines(text).filter((l) => l.trim()).slice(-BOX_LOOKED_AT).reverse().find((l) => /^\s*›/.test(l));
  return Boolean(last) && EMPTY_BOX_OR_PLACEHOLDER.test(last);
}

export function startScreen(text) {
  const s = String(text ?? "");
  if (/trust (this folder|the (contents|files))/i.test(s)) return "trust";
  if (/^\s*(?:[>›]\s*)?1\.\s+Sign in with ChatGPT/m.test(s)) return "signin";
  if (/update available/i.test(s)) return "update";
  return null;
}
