import { isObj } from "./record-base.js";

export function parseMoved(text) {
  try {
    const raw = JSON.parse(text);
    return { version: 1, moved: isObj(raw?.moved) ? raw.moved : {} };
  } catch { return { version: 1, moved: {} }; }
}

export const serializeMoved = (doc) => `${JSON.stringify(doc, null, 1)}\n`;
export const isMoved = (doc, worldId) => Number.isFinite(doc.moved[worldId]);
export const withMoved = (doc, worldId, at) => (isMoved(doc, worldId) ? doc : { ...doc, moved: { ...doc.moved, [worldId]: at } });
