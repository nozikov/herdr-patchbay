const machineOf = (address) => {
  const at = typeof address === "string" ? address.lastIndexOf("/") : -1;
  return at > 0 ? address.slice(0, at) : null;
};

function placeLabel(t, key) {
  const id = t?.labels?.[key];
  if (typeof id !== "string" || !id) return null;
  const machine = machineOf(t.address);
  return machine && !id.startsWith(`${machine}/`) ? `${machine}/${id}` : id;
}

export const tabOfTerm = (t) => placeLabel(t, "herdr.tab");
export const spaceOfTerm = (t) => placeLabel(t, "herdr.space");

const lacksTab = (t) => Boolean(t) && !t.parent && (!t.state || t.state === "live") && !tabOfTerm(t);

export function withPlaces(terms, panesNow, spaceList) {
  const list = terms ?? [];
  if (!list.some(lacksTab)) return list;
  const tabByTerminal = new Map((panesNow() ?? []).filter((p) => p?.terminal && p.tab).map((p) => [p.terminal, p.tab]));
  const spaceByTab = new Map((spaceList ?? []).flatMap((s) => (s.tabs ?? []).map((tab) => [tab.id, s.id])));
  return list.map((t) => {
    const tab = lacksTab(t) ? tabByTerminal.get(t.address) : null;
    if (!tab) return t;
    const space = spaceByTab.get(tab);
    return { ...t, labels: { ...t.labels, "herdr.tab": tab, ...(space ? { "herdr.space": space } : {}) } };
  });
}
