import { writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { text, tokens } from "./kit.mjs";

const RUSSIAN = { file: "whole-page", words: text("page-view").page };
const FILES = join(tmpdir(), "patchbay-preview-chat");
const WIDE = 1280, PART = 800;
const DAYS = [180, 220, 150, 260, 300, 120, 90];

const box = ([x, y, w, h], fill, r = 10) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`;
const words = ([x, y], size, fill, said, weight = 400) => `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${fill}">${said}</text>`;

function upper(k, WORDS) {
  const cards = WORDS.cards.map((name, i) => box([64 + i * 392, 160, 368, 128], k.panel) + words([88 + i * 392, 200], 16, k.fg3, name) + words([88 + i * 392, 256], 40, k.fg, WORDS.values[i], 600));
  const bars = DAYS.map((h, i) => box([120 + i * 154, 720 - h, 96, h], i === 4 ? k.done : k.acc, 6));
  return words([64, 88], 36, k.fg, WORDS.title, 700) + words([64, 124], 18, k.fg3, WORDS.sub) + cards.join("")
    + box([64, 320, 1152, 440], k.panel) + words([88, 364], 20, k.fg, WORDS.chart, 600) + bars.join("");
}

function lower(k, WORDS) {
  const rows = WORDS.rows.map((name, i) => words([88, 116 + i * 56], 18, k.fg2, name) + box([480, 98 + i * 56, 640 - i * 110, 24], k.wait, 5));
  return box([64, 0, 1152, 380], k.panel) + words([88, 52], 20, k.fg, WORDS.table, 600) + rows.join("");
}

export function samplePage(tk, dark, { file, words: said } = RUSSIAN) {
  const k = String(tk.color.panel).startsWith("var(") ? tokens(dark).color : tk.color;
  mkdirSync(FILES, { recursive: true });
  const parts = [upper, lower].map((draw, i) => {
    const path = join(FILES, `${file}-${i}-${dark ? "d" : "l"}-${String(k.panel).slice(1)}.svg`);
    writeFileSync(path, `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDE}" height="${PART}" viewBox="0 0 ${WIDE} ${PART}" font-family="Inter, sans-serif">${box([0, 0, WIDE, PART], k.canvas, 0)}${draw(k, said)}</svg>`);
    return { path, h: PART };
  });
  return { state: "ok", w: WIDE, parts };
}
