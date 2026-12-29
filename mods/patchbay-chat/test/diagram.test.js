import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state } from "./stubs/ui.mjs";
import { chatOf } from "./rows-snapshot.mjs";

const { mdParts } = await import("../md-parts.js");
const { svgOf, colorsOf } = await import("../diagram.js");
const { uiOf } = await import("../lib.js");

const FENCE = "a\n```mermaid\ngraph TD; A-->B\n```\nb";
const inRenderer = (fn) => {
  state.inRenderer = true; state.hits = [];
  try { fn(); } finally { state.inRenderer = false; }
  return state.hits;
};

test("mdParts: a mermaid fence is a diagram part with its source; other fences stay code", () => {
  assert.deepEqual(mdParts(FENCE)[1], { type: "diagram", code: "graph TD; A-->B" });
  assert.deepEqual(mdParts("```js\nx\n```")[0], { type: "code", lang: "js", code: "x" });
});

test("svgOf: Pele's SVG for a flowchart, colours written in, as Herdr's SVG renderer has no CSS variables; null for what is not a diagram", () => {
  const colors = colorsOf(uiOf(null));
  const svg = svgOf("graph TD; A-->B", colors);
  assert.equal(typeof svg, "string");
  assert.match(svg, /<svg/);
  assert.doesNotMatch(svg, /var\(--/);
  assert.equal(svgOf("not a diagram {{{", colors), null);
  assert.equal(svgOf("", colors), null);
});

test("colorsOf: each font has a generic family after it, so a renderer without the chat's fonts falls back to a sans or a mono, never a serif", () => {
  const colors = colorsOf(uiOf(null));
  assert.match(colors.font, /, sans-serif$/);
  assert.match(colors["font-mono"], /, monospace$/);
});

test("colorsOf: the edges' labels are backed by the block's canvas, nodes sit on raise outlined in fg3, lines are fg2", () => {
  const tk = uiOf(null);
  const colors = colorsOf(tk);
  assert.deepEqual([colors.bg, colors.surface, colors["surface-alt"], colors.border, colors.line, colors.muted, colors.fg],
    [tk.color.canvas, tk.color.raise, tk.color.raise, tk.color.fg3, tk.color.fg2, tk.color.fg2, tk.color.fg]);
});

test("hashOf: FNV-1a over 32 bits in base 36, the same name for the same text", async () => {
  const { hashOf } = await import("../diagram.js");
  assert.equal(hashOf(""), (0x811c9dc5).toString(36));
  assert.equal(hashOf("a"), (0xe40c292c).toString(36));
  assert.equal(hashOf("graph TD; A-->B"), hashOf("graph TD; A-->B"));
});

test("rows: a diagram's head and body; a mermaid-free reply keeps its code rows", () => {
  const c = chatOf([{ kind: "agent", id: "a1", text: FENCE }]);
  const kinds = c.rows().filter((r) => r.id.startsWith("a1:")).map((r) => `${r.kind} ${r.id}`);
  assert.deepEqual(kinds, ["agent a1:0", "diagramhead a1:h1", "diagram a1:d1", "agent a1:2"]);
});

test("keys: the code row's key is unchanged while wrapping, and differs when it scrolls", () => {
  const c = chatOf([{ kind: "agent", id: "a1", text: "```js\nconst x = 1;\n```" }]);
  const code = c.rows().find((r) => r.kind === "code");
  const wrap = c.key(code);
  c.codeWrap = true;
  assert.equal(c.key(code), wrap);
  c.codeWrap = false;
  assert.notEqual(c.key(code), wrap);
});

test("keys: a diagram's body changes key as its picture arrives and as its source is opened", () => {
  const c = chatOf([{ kind: "agent", id: "a1", text: FENCE }]);
  const body = c.rows().find((r) => r.kind === "diagram");
  const none = c.key(body);
  c.diagrams = new Map([[body.id, { path: "data/p.svg", w: 200, h: 100 }]]);
  const drawn = c.key(body);
  assert.notEqual(drawn, none);
  c.opened = new Set([body.id]);
  assert.notEqual(c.key(body), drawn);
});

test("presses: the code head's right end flips wrap, the rest copies; the diagram head's Copy copies, the rest opens", () => {
  const c = chatOf([{ kind: "agent", id: "a1", text: `${FENCE}\n\n\`\`\`js\nx\n\`\`\`` }]);
  const copied = [];
  c.copy = (text) => copied.push(text);
  const cx = { notify() {} };
  const rows = c.rows();
  const head = rows.find((r) => r.kind === "codehead");
  const right = c.edges().right;
  c.press = { x: right - 10, at: Date.now() };
  c.clickRow(head.id, rows, cx);
  assert.equal(c.codeWrap, false);
  c.press = { x: c.edges().left + 20, at: Date.now() };
  c.clickRow(head.id, rows, cx);
  assert.deepEqual(copied, ["x"]);
  const dhead = rows.find((r) => r.kind === "diagramhead");
  c.diagrams = new Map([[`a1:d1`, { path: "data/p.svg", w: 200, h: 100 }]]);
  c.press = { x: right - 10, at: Date.now() };
  c.clickRow(dhead.id, rows, cx);
  assert.deepEqual(copied, ["x", "graph TD; A-->B"]);
  c.press = { x: c.edges().left + 20, at: Date.now() };
  c.clickRow(dhead.id, rows, cx);
  assert.equal(c.opened.has("a1:d1"), true);
});

test("the diagram rows and the toggled code rows draw with no handler", () => {
  const c = chatOf([{ kind: "agent", id: "a1", text: `${FENCE}\n\n\`\`\`js\nx\n\`\`\`` }]);
  for (const over of [{}, { diagrams: new Map([["a1:d1", { path: "data/p.svg", w: 900, h: 900 }]]) }, { codeWrap: false, opened: new Set(["a1:d1"]) }]) {
    Object.assign(c, over);
    for (const r of c.rows()) assert.deepEqual(inRenderer(() => c.row(r, c.tk, "v0-")), [], `${r.kind} ${r.id}`);
  }
});

test("diagramParts: the ids the rows give, folded replies included; diagramsFor keeps null when it cannot write", async () => {
  const { diagramParts } = await import("../chat/diagrams.js");
  const items = [{ kind: "agent", id: "a1", text: FENCE }, { kind: "user", id: "u1", text: FENCE }, { kind: "agent", id: "a2", text: "no fence" }];
  assert.deepEqual(diagramParts(items), [{ id: "a1:d1", code: "graph TD; A-->B" }]);
  const c = chatOf(items);
  let notified = 0;
  await c.diagramsFor(diagramParts(items), { sleep: async () => {}, notify: () => { notified++; } });
  assert.equal(c.diagrams.get("a1:d1"), null, "no picture where the home (the stub's /nowhere) cannot be written");
  assert.equal(notified, 1);
  await c.diagramsFor(diagramParts(items), { sleep: async () => {}, notify: () => { notified++; } });
  assert.equal(notified, 1, "nothing new: no redraw");
});

test("svgOf: no remote reference survives, as a diagram's source is the agent's words: a node's image and a click link are dropped", async () => {
  const { unlinked } = await import("../diagram.js");
  const colors = colorsOf(uiOf(null));
  for (const src of ['flowchart TD\n  A@{ img: "http://x.test/f.png", label: "pic" }\n  A --> B', 'flowchart TD\n  A --> B\n  click A "http://x.test/"']) {
    const svg = svgOf(src, colors);
    assert.match(svg, /<svg/);
    assert.doesNotMatch(svg, /<image/);
    assert.doesNotMatch(svg, /href=/);
  }
  assert.equal(unlinked('<g><image href="http://a" x="1"/><a xlink:href="http://b" rel="x"><text>t</text></a></g>'), '<g><a rel="x"><text>t</text></a></g>');
  assert.equal(unlinked('<image xlink:href="http://a"></image><rect/>'), "<rect/>");
});

test("diagramsFor: past the kept count it forgets only what the conversation no longer holds", async () => {
  const { diagramParts } = await import("../chat/diagrams.js");
  const items = Array.from({ length: 205 }, (_, i) => ({ kind: "agent", id: `a${i}`, text: FENCE }));
  const c = chatOf(items);
  const cx = { sleep: async () => {}, notify: () => {} };
  c.diagrams = new Map([["gone:d1", { path: "p", w: 1, h: 1 }]]);
  c.diagramsSeen = new Map([["gone:d1", { stamp: "x", at: Date.now() }]]);
  for (let k = 0; k < 205 && [...c.diagramsSeen.keys()].length < 206; k++) await c.diagramsFor(diagramParts(items), cx);
  assert.equal(c.diagrams.has("gone:d1"), false, "a diagram the conversation lost is forgotten");
  for (const p of diagramParts(items)) assert.equal(c.diagramsSeen.has(p.id), true, p.id);
  let notified = 0;
  await c.diagramsFor(diagramParts(items), { sleep: async () => {}, notify: () => { notified++; } });
  assert.equal(notified, 0, "nothing redrawn once all are drawn");
});

test("fold: a diagram past the fold is hidden; a fold ending in one ends there, its source (no picture yet) cut", () => {
  const long = Array.from({ length: 40 }, (_, i) => `Line ${i + 1} of a long reply.`).join("\n\n");
  const after = { kind: "agent", id: "f1", text: `${long}\n\n\`\`\`mermaid\ngraph TD; A-->B\n\`\`\`\n\nend` };
  let ids = chatOf([after]).rows().map((r) => r.id);
  assert.equal(ids.includes("f1:d1"), false);
  assert.equal(ids.includes("f1:h1"), false);
  assert.equal(ids.includes("fold:f1"), true);
  const graph = Array.from({ length: 60 }, (_, i) => `  N${i} --> N${i + 1}`).join("\n");
  const inside = { kind: "agent", id: "f2", text: `intro\n\n\`\`\`mermaid\ngraph TD\n${graph}\n\`\`\`\n\n${long}` };
  const rows = chatOf([inside]).rows();
  ids = rows.map((r) => r.id);
  assert.equal(ids.includes("f2:d1"), true);
  assert.ok(rows.find((r) => r.id === "f2:d1").clip > 0, "the source is cut where the fold ends");
  assert.equal(ids.includes("f2:2"), false, "the fold ends at the diagram");
  assert.equal(ids.includes("fold:f2"), true);
});

test("fold: a drawn diagram counts as tall as its picture, so the reply folds at it", () => {
  const text = `intro\n\n\`\`\`mermaid\ngraph TD; A-->B\n\`\`\`\n\n${Array.from({ length: 12 }, (_, i) => `Line ${i + 1}.`).join("\n\n")}`;
  const undrawn = chatOf([{ kind: "agent", id: "f3", text }]).rows().map((r) => r.id);
  assert.equal(undrawn.includes("fold:f3"), false, "as source lines it is short");
  const c = chatOf([{ kind: "agent", id: "f3", text }]);
  c.diagrams = new Map([["f3:d1", { path: "p.svg", w: 200, h: 480 }]]);
  const ids = c.rows().map((r) => r.id);
  assert.equal(ids.includes("fold:f3"), true);
  assert.equal(ids.includes("f3:d1"), true);
  assert.equal(ids.includes("f3:2"), false);
});

test("a drawn diagram fits one width: its guess, the fold's part height and the picture drawn agree, wide and narrow, side too", () => {
  for (const [width, side] of [[900, false], [420, false], [900, true], [260, true]]) {
    const c = chatOf([{ kind: "agent", id: "a1", text: FENCE }]);
    Object.assign(c, { width, side });
    const e = { path: "data/p.svg", w: 1200, h: 600 };
    c.diagrams = new Map([["a1:d1", e]]);
    const body = c.rows().find((r) => r.kind === "diagram");
    const calls = [];
    state.calls = calls;
    try { c.row(body, c.tk, "v0-"); } finally { state.calls = null; }
    const drawnW = calls.find((k) => k[0] === "w" && k[1] <= 1200 && k[1] > 50)?.[1];
    const drawnH = e.h * (drawnW / e.w);
    const part = c.partHeight({ id: "a1" }, mdParts(FENCE)[1], 1, Math.max(240, Math.min(width, 672)) - 24);
    assert.equal(c.guess(body) - 24, Math.round(drawnH), `guess ${width} ${side}`);
    assert.equal(part - 58, drawnH, `fold ${width} ${side}`);
  }
});

test("a fold ending on a diagram shown as its source (no picture yet) clips that source, and its guess counts the clip; a drawn picture is never cut", () => {
  const words = Array.from({ length: 10 }, (_, i) => `line ${i}`).join("\n\n");
  const code = ["graph TD;", ...Array.from({ length: 60 }, (_, i) => `  N${i}-->N${i + 1}`)].join("\n");
  const c = chatOf([{ kind: "agent", id: "a1", text: `${words}\n\n\`\`\`mermaid\n${code}\n\`\`\`\n\nafter` }]);
  const body = c.rows().find((r) => r.kind === "diagram");
  assert.ok(body.clip > 0, "clipped");
  assert.equal(c.guess(body), 16 + body.clip);
  const calls = [];
  state.calls = calls;
  try { c.row(body, c.tk, "v0-"); } finally { state.calls = null; }
  assert.ok(calls.some((k) => k[0] === "max_h" && k[1] === body.clip), "drawn cut");
  c.diagrams = new Map([[body.id, { path: "data/p.svg", w: 200, h: 100 }]]);
  const drawn = [];
  state.calls = drawn;
  try { c.row(c.rows().find((r) => r.kind === "diagram"), c.tk, "v0-"); } finally { state.calls = null; }
  assert.ok(!drawn.some((k) => k[0] === "max_h"), "a drawn picture is cut");
});

test("codeWrap is one choice for the whole chat: a press in one copy reaches a copy already running on its next shown tick", () => {
  state.shared = {};
  try {
    const a = chatOf([{ kind: "agent", id: "a1", text: "```js\nx\n```" }]), b = chatOf([{ kind: "agent", id: "a1", text: "```js\nx\n```" }]);
    a.readProps({}); b.readProps({});
    assert.equal(b.codeWrap, true);
    a.setCodeWrap(false);
    let notified = 0;
    const cx = { notify: () => { notified++; } };
    b.watchPrefs(cx);
    assert.equal(b.codeWrap, false);
    assert.equal(notified, 1);
    b.watchPrefs(cx);
    assert.equal(notified, 1, "no change, no redraw");
  } finally { state.shared = undefined; }
});

async function drawingHome(fn) {
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const home = await mkdtemp(join(tmpdir(), "pb-diagrams-"));
  state.appHome = home;
  try { await fn(home); } finally { state.appHome = null; await rm(home, { recursive: true, force: true }); }
}
const quietCx = (over = {}) => { const cx = { n: 0, sleep: async () => {}, notify() { cx.n++; }, ...over }; return cx; };

test("diagramsFor: the picture is a file inside the Herdr home, named by its path relative to it, as image() draws only such files", async () => {
  const { diagramParts, DIAGRAM_DIR } = await import("../chat/diagrams.js");
  await drawingHome(async (home) => {
    const items = [{ kind: "agent", id: "a1", text: FENCE }];
    const c = chatOf(items);
    await c.diagramsFor(diagramParts(items), quietCx());
    const pic = c.diagrams.get("a1:d1");
    assert.ok(pic.path.startsWith(`${DIAGRAM_DIR}/`));
    assert.ok(!pic.path.startsWith("/"));
    const { readFile } = await import("node:fs/promises");
    assert.match(await readFile(`${home}/${pic.path}`, "utf8"), /<svg/);
  });
});

test("diagramsFor: a theme change (other colours) draws the diagram again into another file", async () => {
  const { diagramParts } = await import("../chat/diagrams.js");
  await drawingHome(async () => {
    const items = [{ kind: "agent", id: "a1", text: FENCE }];
    const c = chatOf(items);
    const cx = quietCx();
    await c.diagramsFor(diagramParts(items), cx);
    const first = c.diagrams.get("a1:d1").path;
    c.tk = { ...c.tk, color: { ...c.tk.color, fg: c.tk.color.canvas, canvas: c.tk.color.fg } };
    await c.diagramsFor(diagramParts(items), cx);
    assert.equal(cx.n, 2);
    assert.notEqual(c.diagrams.get("a1:d1").path, first);
  });
});

test("diagramsFor: a file is drawn again after 12 h, well within the day after which prune removes it, so a shown one is never pruned", async () => {
  const { diagramParts } = await import("../chat/diagrams.js");
  const { prune } = await import("../attach.js");
  const HOUR = 3600 * 1000;
  const items = [{ kind: "agent", id: "a1", text: FENCE }];
  const c = chatOf(items);
  const cx = quietCx();
  await c.diagramsFor(diagramParts(items), cx);
  const seen = c.diagramsSeen.get("a1:d1");
  c.diagramsSeen.set("a1:d1", { ...seen, at: Date.now() - 11.9 * HOUR });
  await c.diagramsFor(diagramParts(items), cx);
  assert.equal(cx.n, 1, "within 12 h: trusted");
  c.diagramsSeen.set("a1:d1", { ...seen, at: Date.now() - 12.1 * HOUR });
  await c.diagramsFor(diagramParts(items), cx);
  assert.equal(cx.n, 2, "past 12 h: drawn again");
  let asked = null;
  const exec0 = state.exec;
  state.exec = async (cmd, args) => { asked = args; return { code: 0, stdout: "" }; };
  try { prune(); } finally { state.exec = exec0; }
  const svgAge = Number(/-name "\*\.svg" -mmin \+(\d+)/.exec(asked[1])[1]) * 60 * 1000;
  assert.ok(12 * HOUR < svgAge);
});

test("diagramsFor: one pass draws for at most 40 ms, at least one diagram, the rest on the next passes", async () => {
  const { diagramParts } = await import("../chat/diagrams.js");
  const items = Array.from({ length: 3 }, (_, i) => ({ kind: "agent", id: `a${i}`, text: FENCE }));
  const c = chatOf(items);
  const real = Date.now;
  let now = real();
  Date.now = () => now;
  try {
    const cx = quietCx({ sleep: async () => { now += 50; } });
    await c.diagramsFor(diagramParts(items), cx);
    assert.equal(c.diagramsSeen.size, 1);
    await c.diagramsFor(diagramParts(items), cx);
    assert.equal(c.diagramsSeen.size, 2);
  } finally { Date.now = real; }
});
