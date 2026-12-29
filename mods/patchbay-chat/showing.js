const obj = (v) => (v && typeof v === "object" ? v : {});

export function chatShown(tree, pane = null) {
  if (pane) {
    const list = Array.isArray(pane.panes) ? pane.panes : [];
    if (!pane.tab) return false;
    if (pane.own) return list.some((p) => p.pane === pane.own && p.tab === pane.tab);
    return list.some((p) => p.mod === "patchbay-chat" && p.tab === pane.tab);
  }
  if (!tree || typeof tree !== "object") return false;
  const active = workView(tree);
  return active === undefined ? true : active === "chat";
}

export const chatSelected = (tree) => workView(tree) === "chat";

function workView(tree) {
  const stack = [tree];
  while (stack.length) {
    const n = stack.pop();
    if (!n || typeof n !== "object") continue;
    if (n.id === "work-view" && Array.isArray(n.children)) return typeof n.active === "string" ? n.active : n.children[0]?.id ?? null;
    if (Array.isArray(n.children)) stack.push(...n.children);
  }
  return undefined;
}

const isStarting = (addr, skip, starting) => Boolean(addr) && !skip?.has(addr) && Boolean(starting?.(addr));
export function pickAgent(f, agents, skip = null, starting = null) {
  if (!f || !Array.isArray(agents)) return null;
  const list = skip?.size ? agents.filter((x) => !skip.has(x.address)) : agents;
  const has = (a) => Boolean(a) && list.some((x) => x.address === a);
  if (has(f.terminal)) return f.terminal;
  if (isStarting(f.terminal, skip, starting)) return f.terminal;
  if (list.some((x) => x.address === f.agent && (x.tab == null || x.tab === f.tab))) return f.agent;
  return list.find((x) => x.tab === f.tab)?.address ?? null;
}

export function sideAddrs(terms, side) {
  const out = new Set();
  for (const t of Array.isArray(terms) ? terms : []) if (typeof t?.labels?.["patchbay.side"] === "string" && t.address) out.add(t.address);
  for (const b of Object.values(obj(obj(side).branches))) if (typeof b?.addr === "string") out.add(b.addr);
  return out;
}

export const listOnly = (b) => Boolean(b) && b.addr === null && b.id === null;

export function sideBranch(side, tab) {
  const b = tab ? obj(obj(side).branches)[tab] : null;
  if (!b || typeof b !== "object") return null;
  return listOnly(b) || (typeof b.addr === "string" && b.addr) ? b : null;
}

function layoutNode(tree, id) {
  const stack = [tree];
  while (stack.length) {
    const n = stack.pop();
    if (!n || typeof n !== "object") continue;
    if (n.id === id) return n;
    if (Array.isArray(n.children)) stack.push(...n.children);
  }
  return null;
}

export function sideShown(tree) {
  const panel = layoutNode(tree, "panel"), body = layoutNode(tree, "panel-body");
  return Boolean(panel && body && !panel.hidden && body.active === "side");
}

export const hasPanel = (tree) => Boolean(layoutNode(tree, "panel") && layoutNode(tree, "panel-body"));
