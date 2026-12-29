export const MENU = { W: 300, PAD: 10, HEAD: 24, ROW: 28, SEP: 9, SEG: 32, FOOT: 36, CHIP: 26 };
export const LIST_MAX = 11;

const CHIP_PAD = 20;
const LETTER_W = 7.5;
const CHIP_GAP = 4;
const LEVELS_PAD_Y = 2;
const chipWidth = (word) => CHIP_PAD + LETTER_W * String(word).length;

const providerOf = (m) => (typeof m?.provider === "string" && m.provider ? m.provider : null);

function groupCount(models) {
  let n = 0, last = null;
  for (const m of models) {
    const p = providerOf(m);
    if (p && p !== last) { n++; last = p; }
  }
  return n;
}

export function listHeight(models, rowH) {
  return Math.min(models.length + groupCount(models), LIST_MAX) * (rowH ?? MENU.ROW);
}

export function levelsHeight(models, words, { width = 282, chip = 26, min = 32 } = {}) {
  let rows = 1;
  for (const m of models) {
    let used = 0, n = m.efforts?.length ? 1 : 0;
    for (const e of m.efforts ?? []) {
      const w = chipWidth(words[e] ?? e);
      if (used && used + CHIP_GAP + w > width) { n++; used = w; } else used += (used ? CHIP_GAP : 0) + w;
    }
    rows = Math.max(rows, n);
  }
  return Math.max(min, rows * chip + (rows - 1) * CHIP_GAP + 2 * LEVELS_PAD_Y);
}

export function menuHeight(menu, levels, rowH) {
  return MENU.PAD + MENU.HEAD + listHeight(menu.models, rowH) + MENU.SEP + MENU.HEAD + levelsHeight(menu.models, levels, { width: MENU.W - 18, chip: MENU.CHIP, min: MENU.SEG }) + MENU.FOOT;
}
