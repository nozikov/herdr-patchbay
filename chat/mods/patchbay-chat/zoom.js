import { settings } from "herdr";

function reportedZoom() {
  try { return Number(settings()?.zoom); } catch { return 1; }
}

export function windowZoom() {
  const zoom = reportedZoom();
  return Number.isFinite(zoom) && zoom > 0 ? zoom : 1;
}

export const designPx = (reported) => (Number.isFinite(reported) ? reported / windowZoom() : reported);

export const designSize = (reported) => ({ width: designPx(reported?.width), height: designPx(reported?.height) });
