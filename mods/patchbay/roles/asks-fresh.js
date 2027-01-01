import { setShared, shared } from "herdr";
import { OWNER_ASKS_SAVED } from "./shared.js";

export const lastSaved = () => shared(OWNER_ASKS_SAVED) ?? null;
export const areAsksFresh = (view) => lastSaved() === (view.asksSavedSeen ?? null);

export function tellAsksSaved(view) {
  view.asksSaves = (view.asksSaves ?? 0) + 1;
  view.asksSavedSeen = `${view.queueToken}-${view.asksSaves}`;
  setShared(OWNER_ASKS_SAVED, view.asksSavedSeen);
}
