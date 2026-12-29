import { asksRest } from "./owner-asks-count.js";
import { FOLDED } from "./status-tree.js";
import { markOf } from "./world-mark.js";

export const ALL_WORLDS = ":all";
export const NO_WORLD = ":none";

function placesOf(config) {
  const ids = new Set(), byProject = new Map();
  for (const w of config?.worlds ?? []) {
    ids.add(w.id);
    for (const p of w.projects ?? []) byProject.set(p.id, w.id);
  }
  return (s) => {
    if (s.coordinates != null) return ids.has(s.coordinates) ? s.coordinates : NO_WORLD;
    return byProject.get(s.projectId) ?? NO_WORLD;
  };
}

const waitsForOwner = (s) => !FOLDED.has(s.state) && (s.state === "waiting" || asksRest(s));

function pickedOf(config, wanted) {
  return wanted === NO_WORLD || (config?.worlds ?? []).some((w) => w.id === wanted) ? wanted : ALL_WORLDS;
}

export function worldFilter(sessions, config, wanted) {
  const picked = pickedOf(config, wanted), placeOf = placesOf(config);
  const waits = new Map(), shown = [];
  let waiting = 0, homeless = picked === NO_WORLD;
  for (const s of sessions) {
    if (s.archived) continue;
    const place = placeOf(s);
    if (place === NO_WORLD) homeless = true;
    if (picked === ALL_WORLDS || place === picked) shown.push(s);
    if (!waitsForOwner(s)) continue;
    waiting++;
    waits.set(place, (waits.get(place) ?? 0) + 1);
  }
  const worlds = (config?.worlds ?? []).map((w) => ({ id: w.id, name: w.name || w.id, ...markOf(w), waits: waits.get(w.id) ?? 0 }));
  if (homeless) worlds.push({ id: NO_WORLD, name: null, ...markOf(null), waits: waits.get(NO_WORLD) ?? 0 });
  const elsewhere = picked === ALL_WORLDS ? 0 : waiting - (waits.get(picked) ?? 0);
  return { sessions: shown, world: { picked, worlds, waiting, elsewhere } };
}
