import { shared } from "herdr";
import { layout, run } from "./now.js";
import { openRuns, viewOfTab, TABS } from "../lib/view.js";
import { TAB_SELECT } from "./shared.js";

export function showRuns(runs, view) {
  const tab = runs.find(([name]) => name === TAB_SELECT)?.[1].id;
  const wanted = view ?? viewOfTab(shared(TABS)?.tabs, tab);
  for (const [name, args] of openRuns(layout(), wanted, runs)) run(name, args);
}

export const showTab = (tab, view) => showRuns([[TAB_SELECT, { id: tab }]], view);
