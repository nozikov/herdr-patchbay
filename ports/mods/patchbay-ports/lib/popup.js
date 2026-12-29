export const POPUP_EDGE = 6;
export const WINDOW_MARGIN = 8;
export const WORK_RIGHT = 48;
export const SAME_CLICK = 300;

const zoomOf = (zoom) => (zoom > 0 ? zoom : 1);

export const anchorOf = (bounds, width, zoom, viewport = null) => ({
  x: Math.max(WINDOW_MARGIN, (viewport ? viewport.width - WORK_RIGHT * zoomOf(zoom) : bounds.x + bounds.width) - width * zoomOf(zoom)),
  bottom: bounds.y - POPUP_EDGE,
});

export const atOver = (anchor, height, zoom) => ({ x: anchor.x, y: Math.max(WINDOW_MARGIN, anchor.bottom - height * zoomOf(zoom)) });

export const popupAt = (bounds, { width, height }, zoom, viewport = null) => atOver(anchorOf(bounds, width, zoom, viewport), height, zoom);

export const closedJustNow = (closedAt, now) => now - (Number(closedAt) || 0) < SAME_CLICK;
