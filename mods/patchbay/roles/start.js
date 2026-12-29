import { setShared, shared, settings } from "herdr";
import { CONFIG_SIGNAL } from "../io.js";
import { startView } from "../ui/start.js";
import { isDark } from "../lib/tokens.js";
import { configDue } from "../lib/settings.js";
import { t } from "../lib/i18n.js";
import { tok, NEW_REQ, SAFETY } from "./shared.js";

export const startMethods = {
  initStart(cx) {
    this.config = null;
    const read = this.followConfig(cx, (cx) => cx.notify(), { ownTimer: false });
    this.startCx = cx;
    cx.spawn(read);
    cx.timer.every(SAFETY, (cx) => cx.spawn(read));
  },

  renderStart() {
    if (configDue(shared(CONFIG_SIGNAL), this.configAt).reload) this.startCx.timer.after(0, (cx) => this.configTick(cx));
    const lang = this.config?.language ?? "en";
    const tk = tok(isDark(this.config?.theme, settings()?.dark), this.config?.density);
    return startView(tk, (key) => t(lang, key), () => setShared(NEW_REQ, { projectId: null, at: Date.now() }));
  },
};
