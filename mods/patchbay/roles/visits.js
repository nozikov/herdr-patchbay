import { focused } from "./now.js";
import { currentRow } from "../lib/jump.js";
import { noVisits, visited, stepVisits } from "../lib/visits.js";
import { showTab } from "./open-tab.js";

const focusKey = (f) => (f ? `${f.terminal ?? ""}|${f.tab ?? ""}` : "");

export const visitsMethods = {
  visitsTick() {
    if (!this.config) return;
    const f = focused();
    const key = focusKey(f);
    const going = Boolean(this.visits?.going);
    if (key === this.visitsFocus && !going) return;
    this.visitsFocus = key;
    this.visits = visited(this.visits ?? noVisits(), currentRow(this.keysRows().rows, f)?.id ?? null, Date.now());
  },

  keysVisit(dir) {
    if (!this.config) return;
    const rows = this.keysRows().rows;
    const tabOf = (id) => rows.find((r) => r.id === id)?.tab ?? null;
    const step = stepVisits(this.visits ?? noVisits(), dir, (id) => Boolean(tabOf(id)), Date.now());
    if (!step) return;
    this.visits = step.h;
    const tab = tabOf(step.id);
    showTab(tab, this.viewFor(tab));
  },
};
