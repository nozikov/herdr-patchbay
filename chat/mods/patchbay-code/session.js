import { shared, setShared, panes, focused, spaces } from "herdr";
import { REGISTRY, withTab, withoutTab, tabArgs } from "./lib/tabs.js";
import { tabEntry } from "./kinds.js";

const CODE_MOD = "patchbay-code";

function boundEntry(registry, path) {
  const keys = Object.keys(registry ?? {}).filter(key => registry[key]?.tab != null && registry[key]?.path === path);
  return keys.length === 1 ? keys[0] : null;
}

export function registerTab(tab, given) {
  const registry = shared(REGISTRY) ?? {};
  const token = given.token ?? tabArgs(given).props.token;
  tab.token = token;
  const old = registry[token] ? null : boundEntry(registry, tab.path);
  if (old) { tab.key = old; tab.tabId = registry[old].tab; tab.space = registry[old].space; return; }
  tab.key = token;
  tab.space = registry[token]?.space ?? spaces().find(s => s.active)?.id ?? null;
  const entry = { ...tabEntry(tab.path), root: tab.root, on: tab.on, space: tab.space, tab: null, at: Date.now() };
  setShared(REGISTRY, withTab(registry, token, entry));
}

const codePanes = () => panes().filter(p => p.mod === CODE_MOD);
const tabName = (space, id) => spaces().find(s => s.id === space)?.tabs?.find(t => t.id === id)?.name ?? null;

function paneFor(tab, registry, entry) {
  const free = codePanes().filter(p => !registry[p.pane]);
  const focus = focused();
  const own = free.find(p => p.pane === focus?.pane);
  if (own) return own;
  const named = free.filter(p => tabName(tab.space, p.tab) === entry.name);
  return named.length === 1 ? named[0] : null;
}

export function bindTab(tab) {
  if (tab.closed) return;
  const registry = shared(REGISTRY) ?? {};
  if (tab.key !== tab.token) {
    if (!registry[tab.key]) setShared(REGISTRY, withTab(registry, tab.key, { ...tabEntry(tab.path, tab.head), root: tab.root, on: tab.on, space: tab.space, tab: tab.tabId ?? null, at: Date.now() }));
    return;
  }
  const entry = registry[tab.token] ?? { ...tabEntry(tab.path), root: tab.root, on: tab.on, space: tab.space, tab: null, at: Date.now() };
  const pane = paneFor(tab, registry, entry);
  if (!pane) return;
  tab.key = pane.pane; tab.tabId = pane.tab;
  setShared(REGISTRY, withTab(withoutTab(registry, tab.token), tab.key, { ...entry, tab: pane.tab }));
}

export function updateEntry(tab) {
  const registry = shared(REGISTRY), entry = registry?.[tab.key];
  if (tab.closed || !entry) return;
  setShared(REGISTRY, withTab(registry, tab.key, { ...entry, ...tabEntry(tab.path, tab.head) }));
}

export function unregisterTab(tab) {
  setShared(REGISTRY, withoutTab(shared(REGISTRY), tab.key));
}
