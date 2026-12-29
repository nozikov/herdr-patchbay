import { exec } from "herdr";
import { installedBrowsers } from "../browsers.js";
import { webAddress } from "../links.js";
import { say } from "../phrases.js";
import { held, newRun } from "../run-mark.js";
import { onLinkPanel } from "../ui/link-panel.js";

const OPEN_AFTER_MS = 300, CLOSE_AFTER_MS = 250;
const OPEN_MS = 10000, FIND_DEAD_MS = 15000, LOOK_AGAIN_MS = 10 * 60000;
const known = { at: 0, list: [], run: null };

function look(cx) {
  if (held(known.run) || Date.now() - known.at < LOOK_AGAIN_MS) return;
  const run = known.run = newRun(FIND_DEAD_MS);
  cx.spawn(async (cx) => {
    try {
      const list = await installedBrowsers();
      if (known.run === run && list.length) Object.assign(known, { list, at: Date.now() });
    } finally {
      if (known.run === run) known.run = null;
      cx.notify();
    }
  });
}

const sameLink = (tip, to) => tip?.url === to.chip.url && tip.row === to.under.row.id && tip.from === to.from;
const tipAt = (chat, { chip, under, from }) => ({ url: chip.url, shown: chip.shown, row: under.row.id, from, top: under.top, bottom: under.bottom, offset: chat.scroll.offset?.().y ?? 0 });

export const linkMethods = {
  linkBrowsers() {
    return known.list.filter((b) => this.tk.links.includes(b.key));
  },

  overLink(to, at, cx) {
    const tip = this.linkTip;
    if (tip?.open && at && onLinkPanel(this, at)) { tip.leaving = null; return; }
    if (!to) { this.leaveLink(cx); return; }
    if (sameLink(tip, to)) { tip.leaving = null; return; }
    look(cx);
    const next = this.linkTip = tipAt(this, to);
    cx.timer.after(OPEN_AFTER_MS, (cx) => {
      if (this.linkTip !== next || next.leaving) return;
      next.open = true;
      cx.notify();
    });
    if (tip?.open) cx.notify();
  },

  leaveLink(cx) {
    const tip = this.linkTip;
    if (!tip || tip.leaving) return;
    if (!tip.open) { this.linkTip = null; return; }
    const leaving = tip.leaving = {};
    cx.timer.after(CLOSE_AFTER_MS, (cx) => {
      if (this.linkTip !== tip || tip.leaving !== leaving) return;
      if (tip.over) tip.leaving = null;
      else this.closeLink(cx);
    });
  },

  overLinkPanel(over, cx) {
    const tip = this.linkTip;
    if (!tip) return;
    tip.over = over;
    if (over) tip.leaving = null;
    else this.leaveLink(cx);
  },

  closeLink(cx) {
    if (!this.linkTip) return;
    this.linkTip = null;
    cx.notify();
  },

  openLink(url, cx) {
    if (webAddress(url)) cx.open_url(url);
    this.closeLink(cx);
  },

  openLinkIn(url, key, cx) {
    const browser = this.linkBrowsers().find((b) => b.key === key);
    this.closeLink(cx);
    if (!browser || !webAddress(url)) return;
    cx.spawn(async (cx) => {
      const r = await exec("/usr/bin/open", ["-b", browser.id, url], { timeout: OPEN_MS }).catch(() => null);
      if (r?.code === 0) return;
      this.say(say(this.tk.text, "link.failed", { name: browser.name }), true);
      cx.notify();
    });
  },

  copyLink(url, cx) {
    this.copy(url, `link:${url}`, cx);
    if (!this.linkTip?.open) this.say(this.tk.text.copied);
    cx.notify();
  },
};
