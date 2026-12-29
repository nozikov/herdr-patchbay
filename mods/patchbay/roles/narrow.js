import { window, setShared, shared } from "herdr";
import { layout, run } from "./now.js";
import { narrowNext, narrowDue, railPx, findNode } from "../lib/narrow.js";
import { WINDOW_WIDTH, SIDEBAR_WIDE } from "./shared.js";

const NARROW_DEBUG = "patchbay.narrow.debug";

export const narrowMethods = {
  narrowTick() {
    const root = layout(), sidebar = findNode(root, "sidebar");
    if (!sidebar || !findNode(root, "tabs-row")) return;
    const pub = shared(WINDOW_WIDTH);
    const due = narrowDue(pub, Boolean(sidebar.hidden), this.narrowLast, this.fakeAt);
    this.narrowLast = due.last;
    if (!due.run) return;
    const wide = shared(SIDEBAR_WIDE);
    const state = { hidden: Boolean(sidebar.hidden), sidebarPx: sidebar.size?.px ?? null,
      wide: Number.isFinite(wide) ? wide : null, rail: railPx(window(), root.traffic_lights) };
    const decision = narrowNext(pub.width, state);
    if (decision?.sidebarPx != null) run("layout.resize", { id: "sidebar", px: decision.sidebarPx });
    if (decision && decision.wide !== state.wide) setShared(SIDEBAR_WIDE, decision.wide);
    setShared(NARROW_DEBUG, { width: pub.width, fake: pub.fake === true, ...state, decision, at: Date.now() });
  },
};
