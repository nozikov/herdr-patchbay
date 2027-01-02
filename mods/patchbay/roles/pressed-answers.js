import { setShared, shared } from "herdr";
import { ANSWERS_PRESSED } from "./shared.js";

const KEPT = 20;
const pressOf = (worldId, { id, at }) => `${worldId}/${id}/${at}`;
const pressedNow = () => (Array.isArray(shared(ANSWERS_PRESSED)) ? shared(ANSWERS_PRESSED) : []);

export function trustNoEarlierPress(view) {
  view.pressedEarlier = new Set(pressedNow());
}

export const notePressed = (worldId, ask) => setShared(ANSWERS_PRESSED, [...pressedNow().slice(1 - KEPT), pressOf(worldId, ask)]);

export function isPressedHere(view, { worldId, ask }) {
  const press = pressOf(worldId, ask);
  return pressedNow().includes(press) && !view.pressedEarlier?.has(press);
}
