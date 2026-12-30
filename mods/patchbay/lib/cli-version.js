import { isObj } from "./record-base.js";

const IN_THE_PATH = /\/versions\/(?:bundles\/)?(\d+\.\d+\.\d+[^/@]*)/;
const NUMBER = /\d+\.\d+\.\d+[\w.+-]*/;
const PLATFORM = /-(?:darwin|linux|win32)-[a-z0-9-]+$/;
const FIELDS = ["pid", "started", "exe", "place", "at", "version"];
const INSTALLS_KEPT = 20;
const SECOND = 1000;

export const versionInPath = (path) => IN_THE_PATH.exec(path ?? "")?.[1] ?? null;
export const plainVersion = (text) => NUMBER.exec(text ?? "")?.[0].replace(PLATFORM, "") ?? null;

const isInstall = (x) => isObj(x) && typeof x.version === "string" && Number.isFinite(x.at);

export function parseInstalls(text) {
  try {
    const { programs } = JSON.parse(text);
    return Object.fromEntries(Object.entries(programs).map(([place, list]) => [place, list.filter(isInstall)]));
  } catch { return {}; }
}

export const serializeInstalls = (installs) => JSON.stringify({ version: 1, programs: installs }, null, 1);

export function parseLook(text, startedMs) {
  return String(text ?? "").split("\n").map((line) => line.split("\t")).filter((parts) => parts.length === FIELDS.length)
    .map((parts) => Object.fromEntries(FIELDS.map((name, i) => [name, parts[i].trim()])))
    .map(({ pid, started, exe, place, at, version }) => (
      { pid: Number(pid), started: startedMs(started), exe, place, at: Number(at) * SECOND, version: plainVersion(version) }));
}

export function withInstall(installs, { place, version, at }) {
  const list = installs[place] ?? [];
  if (!place || !version || !Number.isFinite(at) || list.at(-1)?.version === version) return installs;
  return { ...installs, [place]: [...list, { version, at }].slice(-INSTALLS_KEPT) };
}

export function runningVersion(installs, { exe, started, place }) {
  return versionInPath(exe) ?? (installs[place] ?? []).findLast((x) => x.at <= started)?.version ?? null;
}

export const isOutdated = (versions) => Boolean(versions?.running && versions.installed && versions.running !== versions.installed);
export const updateOf = (versions) => (isOutdated(versions) ? { from: versions.running, to: versions.installed } : null);
