import { run, shared, setShared, panes, layout, spaces } from "herdr";
import { REGISTRY, findTab, tabArgs, withTab, pruneTabs } from "./code-tabs.js";
import { tabEntry } from "./kinds.js";
import { OPENING, behind, openRuns } from "./open-view.js";

export function openCode(file) {
  const before = shared(REGISTRY), registry = pruneTabs(before, panes());
  if (Object.keys(before ?? {}).length !== Object.keys(registry).length) setShared(REGISTRY, registry);
  const key = findTab(registry, file.space, file.path);
  if (key !== null) {
    const entry = registry[key];
    if (entry.tab) for (const [name, args] of openRuns(layout(), "terminal", [["tab.select", { id: entry.tab }]])) run(name, args);
    if (file.line) setShared("patchbay.code.goto", { key, line: file.line, at: Date.now() });
    return;
  }
  const args = tabArgs(file), { token } = args.props;
  const entry = { ...tabEntry(file.path), root: file.root, on: file.on, space: file.space, tab: null, at: args.props.at };
  setShared(REGISTRY, withTab(registry, token, entry));
  const opening = behind(layout(), "terminal", spaces(), { space: file.space, tabName: args.name }, args.props.at);
  run("tab.new", opening ? { ...args, focus: false } : args);
  if (opening) setShared(OPENING, opening);
}
