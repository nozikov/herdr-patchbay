export const NARROW_BELOW = 1100;
export const WIDE_ABOVE = 1140;
export const RAIL_BELOW = 160;
const FLOAT_SLACK_PX = 1;
const TRAFFIC_LIGHTS_PAD = 64;
const TRAFFIC_LIGHTS_X_DEFAULT = 12;
const HERDR_RAIL_PX = 44;

const NO_CHANGE = null;
const shrinkToRail = (state, px) => ({ sidebarPx: state.rail, wide: px });
const forgetWithoutResize = () => ({ sidebarPx: null, wide: null });
const restoreOwnerWidth = (state) => ({ sidebarPx: state.wide, wide: null });

export function narrowNext(widthDesign, state) {
  if (!Number.isFinite(widthDesign) || !state || state.hidden) return NO_CHANGE;
  const px = state.sidebarPx;
  if (!Number.isFinite(px)) return NO_CHANGE;
  const narrow = Number.isFinite(state.wide);
  if (!narrow) {
    const ownerChoseRail = px < RAIL_BELOW;
    if (widthDesign >= NARROW_BELOW || ownerChoseRail) return NO_CHANGE;
    return shrinkToRail(state, px);
  }
  if (widthDesign <= WIDE_ABOVE) return NO_CHANGE;
  const draggedWhileNarrow = Math.abs(px - state.rail) > FLOAT_SLACK_PX;
  return draggedWhileNarrow ? forgetWithoutResize() : restoreOwnerWidth(state);
}

export function narrowDue(pub, hidden, last, fakeAt) {
  if (!pub) return { run: false, last };
  const next = { at: pub.at, hidden };
  if (pub.at === last?.at && hidden === last?.hidden) return { run: false, last };
  if (pub.fake && pub.at !== fakeAt) return { run: false, last: next };
  return { run: true, last: next };
}

const windowButtonsOverSidebar = (win) => win?.platform === "macos" && win.titlebar === "none" && !win.fullscreen;

export function railPx(win, trafficLights) {
  if (windowButtonsOverSidebar(win)) return (trafficLights?.[0] ?? TRAFFIC_LIGHTS_X_DEFAULT) + TRAFFIC_LIGHTS_PAD;
  return HERDR_RAIL_PX;
}

export function findNode(tree, id) {
  if (!tree || typeof tree !== "object") return null;
  if (tree.id === id) return tree;
  for (const child of tree.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}
