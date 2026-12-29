import { flag } from "../flags.js";
import { modelVersion } from "./config.js";

const PLAIN = 200000, LONG = 1000000, AUTO_ON_LONG = 400000, SMALLEST_SET = 100000;
const LATE_COMPACTION = 1.1;
const LONG_SINCE = Object.freeze({ opus: [4, 7], sonnet: [5, 0], haiku: [5, 5], fable: [0, 0], mythos: [0, 0] });
const SHORT_FORM = /^(\d+(?:\.\d+)?)([km])?$/i;
const UNITS = { k: 1000, m: 1000000 };

const nativeLong = ({ family, major, minor }) => {
  const [atMajor, atMinor] = LONG_SINCE[family];
  return major > atMajor || (major === atMajor && minor >= atMinor);
};

function modelWindow(meta, dflt) {
  const version = modelVersion(meta.model);
  if (!version || !Object.hasOwn(LONG_SINCE, version.family)) return null;
  if (dflt.disable1m) return PLAIN;
  if (nativeLong(version)) return LONG;
  return version.wide || String(meta.alias ?? "").endsWith("[1m]") ? null : PLAIN;
}

const tokens = (value) => (/^\d+$/.test(String(value ?? "")) && Number(value) >= SMALLEST_SET ? Number(value) : null);

function flagTokens(argv) {
  const m = SHORT_FORM.exec(String(flag(argv, "--autocompact") ?? ""));
  if (!m) return null;
  const n = Number(m[1]) * (m[2] ? UNITS[m[2].toLowerCase()] : 1);
  return tokens(n < 1000 ? n * UNITS.k : n);
}

function setWindow(meta, dflt, argv) {
  const perModel = dflt.modelWindows?.[meta.model] ?? dflt.modelWindows?.[String(meta.model).replace(/-\d{8}$/, "")];
  return tokens(dflt.envWindow) ?? flagTokens(argv) ?? tokens(perModel) ?? tokens(dflt.compactWindow);
}

export function windowOf(meta, dflt, argv = []) {
  if (meta?.window) return meta.window;
  if (!meta || !dflt) return null;
  const most = modelWindow(meta, dflt);
  if (most === null) return null;
  const compacted = setWindow(meta, dflt, argv) ?? (most === LONG ? AUTO_ON_LONG : most);
  const window = dflt.autoCompact === false ? most : Math.min(most, compacted);
  return meta.used > window * LATE_COMPACTION ? null : window;
}
