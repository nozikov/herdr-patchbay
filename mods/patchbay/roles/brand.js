import { setShared, shared, settings, window } from "herdr";
import { CONFIG_SIGNAL } from "../io.js";
import { run, layout } from "./now.js";
import { brandView } from "../ui/brand.js";
import { isDark } from "../lib/tokens.js";
import { findNode, RAIL_BELOW } from "../lib/narrow.js";
import { SIDEBAR_DEFAULT, configDue } from "../lib/settings.js";
import { t } from "../lib/i18n.js";
import { tok, SAFETY } from "./shared.js";

const MACOS = "macos";
const RAIL_PX_MACOS_TRAFFIC_LIGHTS = 76;
const RAIL_PX = 44;

const railWidth = (win) => (win?.platform === MACOS ? RAIL_PX_MACOS_TRAFFIC_LIGHTS : RAIL_PX);

function toggleSidebarRail(px, rail) {
  const width = px();
  if (!rail()) setShared("sidebar.width", width);
  setShared("sidebar.collapsed", !rail());
  run("layout.resize", { id: "sidebar", px: rail() ? (shared("sidebar.width") ?? SIDEBAR_DEFAULT) : railWidth(window()) });
}

export const brandMethods = {
  initBrand(cx) {
    this.config = null;
    const read = this.followConfig(cx, (cx) => cx.notify(), { ownTimer: false });
    this.brandCx = cx;
    cx.spawn(read);
    cx.timer.every(SAFETY, (cx) => cx.spawn(read));
  },

  renderBrand() {
    if (configDue(shared(CONFIG_SIGNAL), this.configAt).reload) this.brandCx.timer.after(0, (cx) => this.configTick(cx));
    const lang = this.config?.language ?? "en";
    const tk = tok(isDark(this.config?.theme, settings()?.dark), this.config?.density);
    const win = window();
    const px = () => findNode(layout(), "sidebar")?.size?.px;
    const rail = () => (px() ?? Infinity) < RAIL_BELOW;
    return brandView({ rail: rail(), mac: win?.platform === MACOS && !win?.fullscreen }, tk, (k) => t(lang, k), {
      jump: () => run("patchbay.find"),
      toggle: () => toggleSidebarRail(px, rail),
    });
  },
};
