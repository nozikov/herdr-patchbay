import { markOf } from "./world-mark.js";

export const ALL = "all";
export const WORK = "work";
export const OLD = "old";
export const NONE = "none";
const DAY_MS = 86400000;
export const OLD_MS = 30 * DAY_MS;
export const AUTHORS = ["all", "me", "co"];

const worldPlace = (id) => `w:${id}`;
export const projectPlace = (id) => `p:${id}`;
const worldsOf = (config) => config?.worlds ?? [];

const PLAIN = new Map([
  [ALL, () => true],
  [WORK, (r) => Boolean(r.work)],
  [OLD, (r, now) => !r.work && now - r.at >= OLD_MS],
  [NONE, (r) => r.projectId === null],
]);

function testOf(place, config) {
  if (PLAIN.has(place)) return PLAIN.get(place);
  const world = worldsOf(config).find((w) => worldPlace(w.id) === place);
  if (!world) return (r) => r.projectId !== null && projectPlace(r.projectId) === place;
  const own = new Set(world.projects.map((p) => p.id));
  return (r) => own.has(r.projectId);
}

export function inPlace(rows, place, config, now) {
  const fits = testOf(place, config);
  return rows.filter((r) => fits(r, now));
}

const YO = String.fromCodePoint(0x451);
const YE = String.fromCodePoint(0x435);
const fold = (text) => text.toLowerCase().replaceAll(YO, YE);
export const queryOf = (text) => fold(text).split(/\s+/).filter(Boolean);

const BY = { all: () => true, me: (r) => !r.byCoordinator, co: (r) => r.byCoordinator };

export function among(rows, { query = "", by = "all" }) {
  const words = queryOf(query);
  return rows.filter((r) => {
    if (!BY[by](r)) return false;
    const text = words.length ? fold(`${r.title}\n${r.body}\n${r.project ?? ""}`) : "";
    return words.every((w) => text.includes(w));
  });
}

function placeList(config) {
  const own = worldsOf(config).flatMap((w) => [{ id: worldPlace(w.id), kind: "world", name: w.name || w.id, ...markOf(w) },
    ...w.projects.map((p) => ({ id: projectPlace(p.id), kind: "project", name: p.name || p.id, ...markOf(w) }))]);
  return [{ id: ALL, kind: ALL }, { id: WORK, kind: WORK }, { id: OLD, kind: OLD }, ...own, { id: NONE, kind: NONE }];
}

export function placesOf(rows, found, { config, now, picked = ALL }) {
  const count = (list, place) => inPlace(list, place, config, now).length;
  return placeList(config).filter((p) => p.id === ALL || p.id === picked || count(rows, p.id) > 0)
    .map((p) => ({ ...p, count: count(found, p.id) }));
}

export const isPlace = (place, config) => placeList(config).some((p) => p.id === place);

export function projectOfPlace(config, place) {
  return worldsOf(config).flatMap((w) => w.projects).find((p) => projectPlace(p.id) === place) ?? null;
}
