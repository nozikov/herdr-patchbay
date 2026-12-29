export const FALLBACK = Object.freeze({
  dark: true,
  lang: "en",
  color: Object.freeze({
    canvas: "#1a1b1e", panel: "#1e1f22", block: "#33353a", blockQuiet: "#9c9fa7", side: "#2b2d30", line: "#393b40", lineSoft: "#313338", raise: "#393b40",
    fg: "#dfe1e5", fg2: "#a3a6ae", fg3: "#8b8f97",
    acc: "#548af7", btn: "#316dea", accFg: "#ffffff", sel: "#2e436e",
    wait: "#f75464", run: "#f2c55c", done: "#5fad65", unread: "#5e95fa", star: "#ffcb2e",
  }),
  size: Object.freeze({ row: 30, row2: 46, dense: 24, head: 36, status: 24, sidebar: 288, icon: 16, glyph: 14, pad: 20, r: 8, rBox: 10, led: 8, live: 20, tile: 28, tileR: 7 }),
  text: Object.freeze({
    terminal: "Terminal",
    chat: "Chat",
    hint: "Terminal or chat · ⌘J",
    noAgent: "No agent in this tab: no chat",
    needsYou: "Needs you",
    shell: "shell",
  }),
});

const obj = (v) => (v && typeof v === "object" ? v : {});

function uiHead(published) {
  const p = obj(published);
  const pc = obj(p.color);
  return {
    dark: typeof p.dark === "boolean" ? p.dark : FALLBACK.dark,
    lang: typeof p.lang === "string" ? p.lang : FALLBACK.lang,
    color: { ...FALLBACK.color, ...pc, btn: pc.btn ?? pc.acc ?? FALLBACK.color.btn },
    size: { ...FALLBACK.size, ...obj(p.size) },
  };
}

export function uiOf(published) {
  const p = obj(published);
  return {
    ...uiHead(published),
    text: { ...FALLBACK.text, ...obj(obj(p.text).view) },
    tint: obj(p.tint),
  };
}

export const chatty = (p) => Boolean(p?.terminal) && (["claude-code", "codex", "opencode", "pi", "antigravity"].includes(p.app) || ["claude", "codex", "opencode", "pi", "antigravity"].includes(p.program?.key));

export function rowOf(published, address) {
  const rows = Array.isArray(published?.rows) ? published.rows : [];
  return (address && rows.find((r) => r.address === address)) || null;
}

const ROW_WORD = { idle: "idle", seen: "idle", done: "done", waiting: "blocked", working: "working" };
const isCodexPane = (pane) => pane?.app === "codex" || pane?.program?.key === "codex";

export function paneStatus(pane, published) {
  const raw = pane?.status ?? null;
  if (raw === "blocked") return raw;
  const row = rowOf(published, pane?.terminal);
  const sidebarKnowsBetter = row && (raw === null || row.rests === true || (isCodexPane(pane) && row.agent === "codex"));
  return sidebarKnowsBetter ? ROW_WORD[row.state] ?? raw : raw;
}
