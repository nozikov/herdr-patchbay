import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO = resolve(HERE, "../../..");
export const LINE_HEIGHT = 1.618;

const DTS_PATHS = [resolve(REPO, "mods/patchbay/gpui-kit.d.ts"), resolve(process.env.HOME ?? "", ".config/herdr-app/gpui-kit.d.ts")];
const DTS = readFileSync(DTS_PATHS.find((p) => existsSync(p)), "utf8");
export const METHODS = new Set([...DTS.matchAll(/^\s+(\w+)(?:<[^>]*>)?\(/gm)].map((m) => m[1]));

const APP_HOME = resolve(process.env.HOME ?? "", ".config/herdr-app");
const SAMPLE_HOME = resolve(REPO, "tools/preview/home");
const HERDRS_OWN = /^(frame|icons|mods\/(files|changes|workspace-chrome))\//;
const WITHOUT_HERDR = resolve(SAMPLE_HOME, "no-herdr.svg");
export function assetFile(path) {
  const file = [resolve(REPO, path), resolve(SAMPLE_HOME, path), resolve(APP_HOME, path)].find((p) => existsSync(p));
  if (!file && HERDRS_OWN.test(path) && !existsSync(APP_HOME)) return WITHOUT_HERDR;
  if (!file) throw new Error(`preview stub: no file at ${path} (looked in ${REPO} and ${APP_HOME})`);
  return file;
}
const svgCache = new Map();
export function svgData(path) {
  if (!svgCache.has(path)) {
    const file = assetFile(path);
    svgCache.set(path, `url("data:image/svg+xml;base64,${readFileSync(file).toString("base64")}")`);
  }
  return svgCache.get(path);
}
