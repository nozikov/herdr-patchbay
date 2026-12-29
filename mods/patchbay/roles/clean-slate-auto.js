import { autoCleanRefusal } from "../lib/clean-slate-auto.js";
import { handsOff, markTry, sessionOf } from "./clean-slate-guard.js";
import { dropLostSlates, spawnCleanSlate } from "./clean-slate.js";

function refusalNow(view, session) {
  return autoCleanRefusal({ session, record: view.store?.records?.[session?.id], facts: view.logs.get(session?.id)?.facts ?? null,
    on: view.config?.coordinator?.autoCleanSlate, now: Date.now() });
}

export const cleanSlateAutoMethods = {
  async cleanSlatePass(cx) {
    if (!this.loaded || !this.config || !this.pidsOk) return;
    dropLostSlates(this);
    if (this.cleanSlates.size) return;
    for (const { id } of this.sessions().filter((s) => refusalNow(this, s) === null)) {
      if (await handsOff(this, id, cx) !== null) continue;
      const session = sessionOf(this, id);
      if (this.cleanSlates.size || refusalNow(this, session) !== null) continue;
      markTry(this, id);
      spawnCleanSlate(this, session, cx, true);
      await this.flush();
      return;
    }
  },
};
