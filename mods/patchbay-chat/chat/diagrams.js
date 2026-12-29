import { appHome } from "herdr";
import * as fs from "fs/promises";
import { mdParts } from "../md-parts.js";
import { drawOf, colorsOf, hashOf } from "../diagram.js";

export const DIAGRAM_DIR = "data/patchbay/chat-diagrams";
const DRAW_BUDGET_MS = 40, REDRAW_AFTER_MS = 12 * 3600 * 1000;
const FENCE = /```[ \t]*mermaid/i;

export function diagramParts(items) {
  return (items ?? []).filter((x) => x.kind === "agent" && FENCE.test(x.text ?? ""))
    .flatMap((x) => mdParts(x.text).flatMap((p, n) => (p.type === "diagram" ? [{ id: `${x.id}:d${n}`, code: p.code }] : [])));
}

async function drawn(code, colors, theme) {
  const pic = drawOf(code, colors);
  if (!pic) return null;
  const path = `${DIAGRAM_DIR}/${hashOf(code)}-${theme}.svg`;
  try {
    await fs.mkdir(`${appHome()}/${DIAGRAM_DIR}`, { recursive: true });
    await fs.writeFile(`${appHome()}/${path}`, pic.svg);
  } catch {
    return null;
  }
  return { path, w: pic.w, h: pic.h };
}

export const diagramMethods = {
  async diagramsFor(parts, cx) {
    this.diagrams ??= new Map();
    this.diagramsSeen ??= new Map();
    const colors = colorsOf(this.tk);
    const theme = hashOf(JSON.stringify(colors));
    const stamp = (p) => `${theme}|${hashOf(p.code)}`;
    const held = new Set(parts.map((p) => p.id));
    for (const k of [...this.diagrams.keys()]) {
      if (!held.has(k)) { this.diagrams.delete(k); this.diagramsSeen.delete(k); }
    }
    const due = parts.filter((p) => {
      const seen = this.diagramsSeen.get(p.id);
      return !seen || seen.stamp !== stamp(p) || Date.now() - seen.at > REDRAW_AFTER_MS;
    });
    if (!due.length) return;
    const start = Date.now();
    for (const p of due) {
      if (Date.now() - start > DRAW_BUDGET_MS) break;
      this.diagrams.set(p.id, await drawn(p.code, colors, theme));
      this.diagramsSeen.set(p.id, { stamp: stamp(p), at: Date.now() });
      await cx.sleep(0);
    }
    cx.notify();
  },
};
