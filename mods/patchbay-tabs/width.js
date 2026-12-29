import { setShared, settings, layout } from "herdr";
import { widthToPublish, SETTLE, sidebarKey } from "./lib.js";

export const WINDOW_WIDTH = "patchbay.window.width";

const lookAtWidthIn = (view, ms) => view.barCx?.timer.after(ms, () => publishWidth(view));

export function publishWidth(view) {
  const measured = view.measured, now = Date.now();
  if (!measured) return;
  if (now - measured.at < SETTLE) { lookAtWidthIn(view, SETTLE - (now - measured.at)); return; }
  const width = widthToPublish(measured, now, settings().zoom, layout(), view.sentWidth);
  if (width === null) return;
  view.sentWidth = width;
  setShared(WINDOW_WIDTH, { width, at: Date.now() });
}

export function noteSize(view, width) {
  const side = sidebarKey(layout()), zoom = settings().zoom, m = view.measured;
  if (width === m?.w && side === m?.side && zoom === m?.zoom) return;
  view.measured = { w: width, at: Date.now(), side, zoom };
  lookAtWidthIn(view, SETTLE);
}
