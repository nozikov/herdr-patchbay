export const SECTION = "layout:patchbay";
const TABS = Array.from({ length: 9 }, (_, i) => `tab.select:${i + 1}`);

const GROUPS = [
  ["navigation", [["find", "patchbay.find"], ["jump", "patchbay.jump"], ["next", "patchbay.next"], ["back", "patchbay.back"], ["forward", "patchbay.forward"], ["tabs", TABS], ["sidebar", "layout.toggle:sidebar"]]],
  ["session", [["newNow", "patchbay.new-now"], ["new", "patchbay.new"], ["settle", "tab.settle"], ["view", "patchbay.view"], ["side", "patchbay.side"], ["sideNew", "patchbay.side-new"]]],
  ["app", [["tasks", "patchbay.tasks"], ["sessions", "patchbay.sessions"], ["ideas", "patchbay.ideas"], ["git", "patchbay.git"], ["history", "patchbay.history"], ["ports", "patchbay-ports.open"], ["settings", "patchbay.settings"], ["theme", "patchbay.theme"], ["layout", "layout.switch"]]],
];

export const CODE_TAB_KEYS = Object.freeze([["codeDeclaration", "alt-cmd-b"], ["codeUsages", "alt-cmd-u"], ["codeBack", "ctrl--"], ["codeForward", "ctrl-shift--"],
  ["codeNextChange", "ctrl-alt-shift-down"], ["codePrevChange", "ctrl-alt-shift-up"]]);

const MODS = { cmd: "⌘", ctrl: "⌃", alt: "⌥", shift: "⇧" };
const NAMED = { escape: "Esc", enter: "↵", tab: "⇥", space: "Space", backspace: "⌫", delete: "⌦",
  up: "↑", down: "↓", left: "←", right: "→" };
const CHORD = /^((?:(?:cmd|ctrl|alt|shift)-)*)(.+)$/;

function chord(s) {
  const m = CHORD.exec(s);
  const mods = m[1] ? m[1].slice(0, -1).split("-").map((x) => MODS[x]) : [];
  const key = NAMED[m[2]] ?? (m[2].length === 1 || /^f\d+$/.test(m[2]) ? m[2].toUpperCase() : m[2]);
  return [mods, key];
}

export function formatKeys(keys) {
  return String(keys).trim().split(/\s+/).map((c) => { const [mods, key] = chord(c); return [...mods, key].join(" "); }).join(", ");
}

export function shortcutGroups(bindings) {
  const list = Array.isArray(bindings) ? bindings.filter((b) => b && typeof b.keys === "string" && typeof b.action === "string") : [];
  const own = list.filter((b) => b.section === SECTION);
  const global = list.filter((b) => b.section === "global" && !own.some((o) => o.keys === b.keys));
  const keyOf = (action) => (own.find((b) => b.action === action) ?? global.find((b) => b.action === action))?.keys ?? null;
  const shown = (actions) => {
    if (!Array.isArray(actions)) { const k = keyOf(actions); return k === null ? null : formatKeys(k); }
    const ks = actions.map(keyOf);
    const first = ks.find((k) => k !== null);
    if (first === undefined) return null;
    const prefix = (k) => CHORD.exec(k)?.[1];
    const all = ks.every((k, i) => k !== null && !/\s/.test(k) && chord(k)[1] === String(i + 1) && prefix(k) === prefix(ks[0]));
    if (!all) return formatKeys(first);
    return [...chord(ks[0])[0], "1…9"].join(" ");
  };
  const bound = GROUPS.map(([id, rows]) => ({ id, rows: rows.map(([rid, actions]) => ({ id: rid, keys: shown(actions) })) }));
  return [...bound, { id: "code", rows: CODE_TAB_KEYS.map(([id, keys]) => ({ id, keys: formatKeys(keys) })) }];
}
