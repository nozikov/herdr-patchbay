import { readFileSync } from "node:fs";
import { LINE_HEIGHT, assetFile, svgData } from "./assets.mjs";
import { FONTS } from "./style.mjs";
import { Node, wrap, nodeOf } from "./node.mjs";
import { esc, litHtml } from "./markdown.mjs";
import { editorHtml } from "./code.mjs";

const styleOf = (css) => [...css].map(([k, v]) => `${k}:${v}`).join(";");

const textLeaf = (n, ellipsis) => {
  const st = ellipsis ? ' style="overflow:hidden;text-overflow:ellipsis;min-width:0"' : "";
  return `<span class="t"${st}>${esc(n.text)}</span>`;
};

const MIME = [[".svg", "image/svg+xml"], [".png", "image/png"]];
const mimeOf = (file) => MIME.find(([ext]) => file.endsWith(ext))?.[1] ?? "image/jpeg";

function kindCss(n, css) {
  if (n.kind === "svg") {
    const m = svgData(n.extra.path);
    css.set("background-color", "currentColor");
    css.set("-webkit-mask", `${m} center / 100% 100% no-repeat`);
    css.set("mask", `${m} center / 100% 100% no-repeat`);
  } else if (n.kind === "image") {
    const file = assetFile(n.extra.path);
    css.set("background", `url("data:${mimeOf(file)};base64,${readFileSync(file).toString("base64")}") center / contain no-repeat`);
  }
}

const SINGLE_LINE = "white-space:pre;overflow:hidden;text-overflow:clip;min-width:0;flex:1 1 0%";
const MULTI_LINE = "white-space:pre-wrap;min-width:0;flex:1 1 0%";
function inputInner(n, css) {
  const s = n.extra.state;
  const v = s.value();
  const multi = n.kind === "textarea";
  const ph = !v;
  const text = ph ? s.placeholder : v;
  if (multi && s.rows && !css.has("height")) css.set("min-height", `calc(${s.rows} * 1lh)`);
  return `<span class="t${ph ? " ph" : ""}" style="${multi ? MULTI_LINE : SINGLE_LINE}">${esc(text)}</span>`;
}

const INNER = {
  input: inputInner,
  textarea: inputInner,
  markdown: (n) => litHtml(n.extra.text, n.extra.lights ?? []),
  html: (n) => n.extra.html,
  editor: (n) => editorHtml(n.extra.state),
};
const innerOf = (n, css) => (Object.hasOwn(INNER, n.kind) ? INNER[n.kind](n, css) : "");

function walk(n, ellipsis, hover) {
  if (!(n instanceof Node)) return textLeaf(n, ellipsis);
  if (n.id && hover.has(n.id) && !n.extra.hovered) { n.extra.hovered = true; for (const f of n.hovers) f(wrap(n)); }
  const css = new Map(n.css);
  kindCss(n, css);
  const kids = ellipsis || n.ellipsis;
  const inner = innerOf(n, css) + n.kids.map((k) => walk(k, kids, hover)).join("");
  const attrs = [n.kind === "markdown" ? `class="n k-markdown md"` : `class="n k-${n.kind}"`];
  if (n.id) attrs.push(`data-id="${esc(n.id)}"`);
  return `<div ${attrs.join(" ")} style="${esc(styleOf(css))}">${inner}</div>`;
}

export function toHtml(el, { hover: forcedHoverIds } = {}) {
  const n = el instanceof Node ? el : nodeOf(el);
  if (!n) throw new Error("toHtml wants an element");
  return walk(n, false, new Set(forcedHoverIds ?? []));
}

export function pageCss(fontDir) {
  const face = (w, f) => `@font-face{font-family:"Inter";font-weight:${w};src:url("${fontDir}/${f}") format("truetype")}`;
  return `${face(400, "Inter-Regular.ttf")}${face(500, "Inter-Medium.ttf")}${face(600, "Inter-SemiBold.ttf")}${face(700, "Inter-SemiBold.ttf")}
html,body{margin:0;padding:0}
body{font-family:-apple-system,"Inter",sans-serif;font-size:13px;white-space:pre-wrap;line-height:${LINE_HEIGHT};-webkit-font-smoothing:antialiased;font-synthesis:none}
.n{box-sizing:border-box;border:0 solid transparent;display:block;margin:0;padding:0;min-width:auto}
.t{display:block}
.ph{opacity:.5}
.md{white-space:normal}
.md .mdp,.md .mdl,.md .mdh,.md .mdpre,.md .mdt,.md .mdq{margin:0 0 8px 0}
.md>:last-child{margin-bottom:0}
.md .mdl{padding-left:28px}
.md .mdh{font-size:1.15em;font-weight:600}
.md code.mdc{font-family:${FONTS["JetBrains Mono"]};font-size:.9em;padding:0 3px;border-radius:3px;background:rgba(127,127,127,.18)}
.md .mdpre,.k-editor .mdpre{font-family:${FONTS["JetBrains Mono"]};font-size:12px;line-height:1.5;padding:8px 10px;border-radius:6px;background:rgba(127,127,127,.12);white-space:pre-wrap}
.md .mdt{border-collapse:collapse}.md .mdt td,.md .mdt th{border:1px solid rgba(127,127,127,.35);padding:2px 6px;text-align:left}
.md .mdq{border-left:3px solid rgba(127,127,127,.4);padding-left:8px;opacity:.85}
.md .mda{color:inherit;text-decoration:underline}`;
}
