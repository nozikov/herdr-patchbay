import { run, shared, layout, spaces } from "herdr";
import { TABS, openRuns, viewOfTab } from "./open-view.js";

function show(tab, opens) {
  for (const [name, args] of openRuns(layout(), viewOfTab(shared(TABS)?.tabs, tab), opens)) run(name, args);
}

export const showTab = (tab) => show(tab, [["tab.select", { id: tab }]]);

export function showSpace(space) {
  const tab = spaces().find((s) => s.id === space)?.tabs?.find((x) => x.active)?.id ?? null;
  show(tab, [["space.select", { id: space }]]);
}
