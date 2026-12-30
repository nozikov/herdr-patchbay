const SHELLS = new Set(["zsh", "bash", "sh", "fish", "nu", "dash", "ksh", "tcsh", "csh", "elvish", "xonsh"]);
const POSIX_QUOTING_SHELLS = new Set(["sh", "bash", "zsh", "dash", "ksh"]);
const programName = (word) => String(word ?? "").split("/").pop().replace(/^-/, "");
export function isShell(word) {
  if (!word) return false;
  return SHELLS.has(programName(word));
}

export const quotesAsPosix = (word) => POSIX_QUOTING_SHELLS.has(programName(word));

const lines = (text) => String(text ?? "").split("\n").map((l) => l.trimEnd());

export function shellQuiet(text) {
  const last = lines(text).filter((l) => l.trim()).pop();
  return Boolean(last) && /(^|\s)[❯$#%>»➜λ]$/.test(last.trim());
}

export function shellQuote(word) {
  const s = String(word ?? "");
  if (/^[A-Za-z0-9_\-./:@%+,][A-Za-z0-9_\-./=:@%+,]*$/.test(s)) return s;
  return `'${s.replace(/'/g, "'\\''")}'`;
}

const LAST_CONTROL = 0x1f, DELETE = 0x7f;
const hasControl = (word) => [...String(word ?? "")].some((sign) => sign.charCodeAt(0) <= LAST_CONTROL || sign.charCodeAt(0) === DELETE);

function wordsLine(argv) {
  if (!Array.isArray(argv) || !argv.length) return null;
  if (argv.some(hasControl)) return null;
  return argv.map(shellQuote).join(" ");
}

export function lineIn(folder, argv) {
  const line = wordsLine(argv);
  return line && `cd ${shellQuote(folder)} && ${line}`;
}
