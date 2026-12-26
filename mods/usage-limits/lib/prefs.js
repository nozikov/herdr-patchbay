const listOf = (p, key) => [...(p?.[key] ?? [])];

const normalize = (p) => ({
  hidden: listOf(p, "hidden"),
  hiddenWindows: listOf(p, "hiddenWindows"),
  shownWindows: listOf(p, "shownWindows"),
  showResetTime: p?.showResetTime === true,
  showRunOut: p?.showRunOut === true,
  showLeft: p?.showLeft === true,
  showBars: p?.showBars !== false,
  otherMachines: p?.otherMachines === true,
  sessionOnBar: listOf(p, "sessionOnBar"),
  panelHidden: listOf(p, "panelHidden"),
  panelHiddenWindows: listOf(p, "panelHiddenWindows"),
  folded: listOf(p, "folded"),
  spendOnBar: { ...(p?.spendOnBar ?? {}) },
});

export function effectivePrefs(saved, layoutPresets) {
  return normalize(saved ?? layoutPresets);
}

const windowKey = (providerId, windowId) => `${providerId}:${windowId}`;

export function isShown(prefs, providerId, windowId, offBarByDefault = false) {
  if (prefs.hidden.includes(providerId)) return false;
  if (windowId == null) return true;
  const key = windowKey(providerId, windowId);
  return offBarByDefault ? (prefs.shownWindows ?? []).includes(key) : !prefs.hiddenWindows.includes(key);
}

const flip = (list, item) => (list.includes(item) ? list.filter((x) => x !== item) : [...list, item]);

export function toggleProvider(prefs, providerId) {
  return { ...normalize(prefs), hidden: flip(prefs.hidden, providerId) };
}

export function toggleWindow(prefs, providerId, windowId, offBarByDefault = false) {
  const n = normalize(prefs);
  const key = windowKey(providerId, windowId);
  return offBarByDefault ? { ...n, shownWindows: flip(n.shownWindows, key) } : { ...n, hiddenWindows: flip(n.hiddenWindows, key) };
}

export function toggleShowResetTime(prefs) {
  return { ...normalize(prefs), showResetTime: !prefs.showResetTime };
}

export function toggleShowRunOut(prefs) {
  return { ...normalize(prefs), showRunOut: !prefs.showRunOut };
}

export function toggleShowLeft(prefs) {
  return { ...normalize(prefs), showLeft: !prefs.showLeft };
}

export function toggleShowBars(prefs) {
  return { ...normalize(prefs), showBars: !prefs.showBars };
}

export function toggleOtherMachines(prefs) {
  return { ...normalize(prefs), otherMachines: !prefs.otherMachines };
}

export const isOnBar = (prefs, row) => prefs.sessionOnBar.includes(row);

export function toggleOnBar(prefs, row) {
  return { ...normalize(prefs), sessionOnBar: flip(prefs.sessionOnBar, row) };
}

export function toggleAllOnBar(prefs, rows) {
  const shown = rows.filter((row) => isOnBar(prefs, row));
  const others = prefs.sessionOnBar.filter((row) => !rows.includes(row));
  return { ...normalize(prefs), sessionOnBar: shown.length ? others : [...others, ...rows] };
}

export const inPanel = (prefs, id) => !(prefs.panelHidden ?? []).includes(id);

export const inPanelWindow = (prefs, providerId, windowId) => inPanel(prefs, providerId) && !(prefs.panelHiddenWindows ?? []).includes(windowKey(providerId, windowId));

export const anyInPanel = (prefs, id, windowIds) => inPanel(prefs, id) && (windowIds.length === 0 || windowIds.some((w) => inPanelWindow(prefs, id, w)));

function withPanelWindows(prefs, providerId, windowIds, shownIds) {
  const keys = windowIds.map((w) => windowKey(providerId, w));
  const others = prefs.panelHiddenWindows.filter((key) => !keys.includes(key));
  const hidden = shownIds.length ? windowIds.filter((w) => !shownIds.includes(w)).map((w) => windowKey(providerId, w)) : [];
  const otherAgents = prefs.panelHidden.filter((id) => id !== providerId);
  return { ...prefs, panelHidden: shownIds.length ? otherAgents : [...otherAgents, providerId], panelHiddenWindows: [...others, ...hidden] };
}

export function togglePanel(prefs, id, windowIds = []) {
  const n = normalize(prefs);
  if (anyInPanel(n, id, windowIds)) return { ...n, panelHidden: [...n.panelHidden, id] };
  const back = { ...n, panelHidden: n.panelHidden.filter((x) => x !== id) };
  return anyInPanel(back, id, windowIds) ? back : withPanelWindows(back, id, windowIds, windowIds);
}

export function togglePanelWindow(prefs, providerId, windowId, windowIds) {
  const n = normalize(prefs);
  const shown = windowIds.filter((w) => inPanelWindow(n, providerId, w));
  return withPanelWindows(n, providerId, windowIds, flip(shown, windowId));
}

export const isFolded = (prefs, providerId) => (prefs.folded ?? []).includes(providerId);

export function toggleFolded(prefs, providerId) {
  const n = normalize(prefs);
  return { ...n, folded: flip(n.folded, providerId) };
}

export function spendOnBar(prefs, providerId, byDefault) {
  const v = prefs.spendOnBar?.[providerId];
  return typeof v === "boolean" ? v : byDefault;
}

export function toggleSpendOnBar(prefs, providerId, current) {
  const n = normalize(prefs);
  return { ...n, spendOnBar: { ...n.spendOnBar, [providerId]: !current } };
}
