import { register, render } from "./vendor/pele/core.js";
import flowchart from "./vendor/pele/diagrams/flowchart.js";
import sequence from "./vendor/pele/diagrams/sequence.js";
import state from "./vendor/pele/diagrams/state.js";
import klass from "./vendor/pele/diagrams/class.js";
import er from "./vendor/pele/diagrams/er.js";
import gantt from "./vendor/pele/diagrams/gantt.js";
import pie from "./vendor/pele/diagrams/pie.js";
import mindmap from "./vendor/pele/diagrams/mindmap.js";
import timeline from "./vendor/pele/diagrams/timeline.js";
import gitGraph from "./vendor/pele/diagrams/gitGraph.js";
import { SANS, MONO } from "./ui/look.js";

register(flowchart, sequence, state, klass, er, gantt, pie, mindmap, timeline, gitGraph);

export function colorsOf(tk) {
  const c = tk.color;
  return { bg: c.canvas, fg: c.fg, muted: c.fg2, line: c.fg2, surface: c.raise, "surface-alt": c.raise,
    border: c.fg3, accent: c.acc, font: `${SANS}, sans-serif`, "font-mono": `${MONO}, monospace` };
}

export function bake(svg, colors) {
  const short = {};
  let out = svg.replace(/--(_[a-z]+):var\(--pele-([a-z-]+),([^)]*)\);?/g, (_all, name, pele, fallback) => {
    short[name] = colors[pele] || fallback;
    return "";
  });
  out = out.replace(/var\(--(_[a-z]+)\)/g, (all, name) => short[name] ?? all);
  out = out.replace(/var\(--pele-([a-z0-9-]+),([^)]*)\)/g, (_all, pele, fallback) => colors[pele] || fallback);
  return out.replace(/style="rx:([\d.]+)px"/g, 'rx="$1"');
}

export function unlinked(svg) {
  return svg.replace(/<image\b[^>]*?(?:\/>|>[\s\S]*?<\/image>)/gi, "")
    .replace(/\s(?:xlink:)?href\s*=\s*(?:"[^"]*"|'[^']*')/gi, "");
}

const positive = (n) => Number.isFinite(n) && n > 0;

export function drawOf(code, colors) {
  if (!String(code ?? "").trim()) return null;
  try {
    const r = render(String(code), { fontFamily: SANS });
    if (!r?.svg || !positive(r.width) || !positive(r.height)) return null;
    return { svg: unlinked(bake(r.svg, colors)), w: r.width, h: r.height };
  } catch {
    return null;
  }
}

export const svgOf = (code, colors) => drawOf(code, colors)?.svg ?? null;

const FNV1A_32_OFFSET = 0x811c9dc5;
const FNV1A_32_PRIME = 0x01000193;

export function hashOf(text) {
  let h = FNV1A_32_OFFSET;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), FNV1A_32_PRIME);
  return (h >>> 0).toString(36);
}
