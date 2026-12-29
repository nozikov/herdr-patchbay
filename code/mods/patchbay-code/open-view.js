export const STACK = "work-view";
export const TABS = "patchbay.tabs";
export const OPENING = "patchbay.view.opening";
const CHILD = { terminal: "main", chat: "chat" };

export const childFor = (view) => (view === "chat" ? CHILD.chat : CHILD.terminal);

export function stackActive(tree, id) {
  const stack = [tree];
  while (stack.length) {
    const n = stack.pop();
    if (!n || typeof n !== "object") continue;
    if (n.id === id && Array.isArray(n.children)) return typeof n.active === "string" ? n.active : n.children[0]?.id ?? null;
    if (Array.isArray(n.children)) stack.push(...n.children);
  }
  return null;
}

export function openRuns(tree, view, opens) {
  const active = stackActive(tree, STACK), child = childFor(view);
  const shows = active === null || view === null || active === child;
  return shows ? opens : [["layout.select", { stack: STACK, child }], ...opens];
}

export function viewOfTab(tabs, tab) {
  if (!tabs || !tab) return null;
  return tabs[tab]?.view === "chat" ? "chat" : "terminal";
}

export function behind(tree, view, spaceList, { space = null, tabName = null }, at) {
  const active = stackActive(tree, STACK);
  if (active === null || view === null || (view !== "chat" && active === childFor(view))) return null;
  return { at, view, space, tabName, known: (spaceList ?? []).flatMap((s) => (s.tabs ?? []).map((x) => x.id)) };
}
