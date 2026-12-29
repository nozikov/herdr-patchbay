import { props, shared, setShared, closeOverlay } from "herdr";
import { showTab } from "./open-tab.js";
import { configStart, configDue } from "../lib/settings.js";
import { CONFIG_SIGNAL, loadConfig, programsOfThisRun, askProgramsAgain } from "../io.js";
import { CMD_TICK } from "./shared.js";

export const commonMethods = {
  followConfig(cx, after, { ownTimer = true, every = CMD_TICK } = {}) {
    this.configGen = 0;
    this.configAt = configStart(shared(CONFIG_SIGNAL));
    this.configRead = async (cx) => {
      const gen = ++this.configGen;
      try { const config = await loadConfig(); if (gen === this.configGen) this.config = config; } catch {}
      await after?.(cx);
    };
    if (ownTimer) cx.timer.every(every, (cx) => this.configTick(cx));
    return this.configRead;
  },

  configTick(cx) {
    const due = configDue(shared(CONFIG_SIGNAL), this.configAt);
    this.configAt = due.at;
    if (!due.reload) return;
    askProgramsAgain();
    cx.spawn(this.configRead);
  },

  async loadKnown() {
    try {
      const programs = (await programsOfThisRun()).filter((p) => p.run?.length);
      this.knownKeys = new Set(programs.map((p) => p.key));
      this.knownIcons = new Map(programs.map((p) => [p.key, p.icon ?? null]));
      this.agentsUnnamed = false;
    } catch {}
  },

  share(key, value) {
    const json = JSON.stringify(value);
    this.published ??= {};
    if (this.published[key] === json) return;
    this.published[key] = json;
    setShared(key, value);
  },

  pick(row) {
    if (!row?.tab) return;
    showTab(row.tab);
    closeOverlay(props().overlay);
  },
};
