import { adapterFor } from "./agents/index.js";
import { fields, programAt } from "./agents/flags.js";

export { modelName } from "./agents/model-name.js";

export const parseDefaults = (kind, stdout) => adapterFor(kind)?.parseDefaults(fields(stdout)) ?? {};

export async function defaults(kind, run) {
  const ad = adapterFor(kind);
  if (!ad) return {};
  let stdout = "";
  try { stdout = (await run(ad.defaultsScript, kind))?.stdout ?? ""; } catch {}
  return parseDefaults(kind, stdout);
}

export const current = (kind, argv, meta, dflt) => adapterFor(kind)?.current(argv ?? [], meta ?? {}, dflt ?? {}) ?? null;

export const menuFor = (kind, dflt, currentRow = null) => adapterFor(kind)?.menu(dflt ?? null, currentRow) ?? null;

export function rowFor(kind, running, dflt = null) {
  const ad = adapterFor(kind);
  return ad ? ad.row(running, dflt) : running?.model ?? null;
}

export function keptFlags(kind, argv) {
  const ad = adapterFor(kind);
  if (!ad) return [];
  const all = argv ?? [];
  const i = programAt(all, ad.program);
  return ad.keptFlags(all.slice(i < 0 ? 1 : i + 1));
}

export function argvFor(kind, sessionId, pick, kept, program = adapterFor(kind)?.program) {
  const ad = adapterFor(kind);
  return ad && sessionId ? ad.argv(program, sessionId, pick, kept) : null;
}

export function programFor(kind, argv) {
  const ad = adapterFor(kind);
  if (!ad) return kind;
  const all = argv ?? [];
  const w = String(all[programAt(all, ad.program)] ?? "");
  return w.startsWith("/") && w.split("/").pop() === ad.program ? w : ad.program;
}

export function shellQuote(word) {
  const s = String(word ?? "");
  if (/^[A-Za-z0-9_\-./:@%+,][A-Za-z0-9_\-./=:@%+,]*$/.test(s)) return s;
  return `'${s.replace(/'/g, "'\\''")}'`;
}

export function commandLine(argv) {
  if (!Array.isArray(argv) || !argv.length) return null;
  if (argv.some((w) => /[\u0000-\u001f\u007f]/.test(String(w ?? "")))) return null;
  return argv.map(shellQuote).join(" ");
}

export function pickOk(menu, pick) {
  if (!menu?.models || !pick || typeof pick !== "object") return false;
  const m = menu.models.find((x) => x.id === pick.model);
  if (!m) return false;
  return pick.effort == null || m.efforts.includes(pick.effort);
}

const ELAPSED = /^((\d+-)?\d+:)?\d+:\d+$/;
const SECONDS_IN = [1, 60, 3600, 86400];

export function parseEtime(text) {
  const elapsed = String(text ?? "").trim();
  if (!ELAPSED.test(elapsed)) return null;
  return elapsed.split(/[-:]/).reverse().reduce((total, count, i) => total + Number(count) * SECONDS_IN[i], 0);
}
