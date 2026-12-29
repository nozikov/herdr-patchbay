const LITERAL = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/y;

const scalarSpan = (start, end) => ({ type: "scalar", start, end });
const memberSpan = (key, keySpan, value) => ({ key, start: keySpan.start, end: value.end, value });
const elementSpan = (value) => ({ start: value.start, end: value.end, value });

function spanTree(raw) {
  let i = 0;
  const fail = (what) => { throw new Error(`not JSON: ${what} at ${i}`); };
  const ws = () => { while (i < raw.length && (raw[i] === " " || raw[i] === "\t" || raw[i] === "\n" || raw[i] === "\r")) i++; };
  function string() {
    const start = i++;
    for (;;) {
      if (i >= raw.length) fail("unterminated string");
      const ch = raw[i];
      if (ch === '"') { i++; return scalarSpan(start, i); }
      if (ch < " ") fail("control character in a string");
      i += ch === "\\" ? 2 : 1;
    }
  }
  function container(close, member) {
    const start = i++;
    const elems = [];
    ws();
    if (raw[i] === close) { i++; return { start, end: i, elems }; }
    for (;;) {
      elems.push(member());
      ws();
      if (raw[i] === ",") { i++; continue; }
      if (raw[i] === close) { i++; return { start, end: i, elems }; }
      fail(`',' or '${close}'`);
    }
  }
  function value() {
    ws();
    const ch = raw[i];
    if (ch === "{") {
      return { type: "object", ...container("}", () => {
        ws();
        if (raw[i] !== '"') fail("a key");
        const k = string();
        ws();
        if (raw[i] !== ":") fail("':'");
        i++;
        const v = value();
        return memberSpan(JSON.parse(raw.slice(k.start, k.end)), k, v);
      }) };
    }
    if (ch === "[") return { type: "array", ...container("]", () => elementSpan(value())) };
    if (ch === '"') return string();
    LITERAL.lastIndex = i;
    const m = LITERAL.exec(raw);
    if (!m) fail("a value");
    const start = i;
    i += m[0].length;
    return scalarSpan(start, i);
  }
  const root = value();
  ws();
  if (i !== raw.length) fail("text after the end");
  return root;
}

function fileStyle(raw) {
  return { nl: raw.includes("\r\n") ? "\r\n" : "\n", unit: /\n([ \t]+)\S/.exec(raw)?.[1] ?? "  " };
}

function lineIndent(raw, pos) {
  const from = raw.lastIndexOf("\n", pos - 1) + 1;
  return /^[ \t]*/.exec(raw.slice(from, pos))[0];
}

const elemsOnOwnLines = (raw, node) => /[\r\n]/.test(raw.slice(node.start, node.elems[0].start));

function serialize(value, ctx, base, multi) {
  const json = JSON.stringify(value);
  if (json === undefined) throw new Error("not a JSON value");
  return multi ? JSON.stringify(value, null, ctx.unit).split("\n").join(ctx.nl + base) : json;
}

const splice = (raw, from, to, text) => raw.slice(0, from) + text + raw.slice(to);

function child(node, seg) {
  if (node.type === "object" && typeof seg === "string") return node.elems.findLast((e) => e.key === seg) ?? null;
  if (node.type === "array" && Number.isInteger(seg) && seg >= 0) return node.elems[seg] ?? null;
  throw new Error(`no ${JSON.stringify(seg)} in a ${node.type}`);
}

function missingTail(rest, value) {
  return rest.reduceRight((v, seg) => {
    if (typeof seg === "string") return { [seg]: v };
    if (seg === 0) return [v];
    throw new Error(`cannot make index ${seg}`);
  }, value);
}

function insert(raw, ctx, node, seg, value) {
  if (node.type === "array" && seg !== node.elems.length) throw new Error(`index ${seg} past the end`);
  const head = node.type === "object" ? `${JSON.stringify(seg)}: ` : "";
  const n = node.elems.length;
  if (n === 0) {
    const outer = lineIndent(raw, node.start), base = outer + ctx.unit;
    return splice(raw, node.start + 1, node.end - 1, `${ctx.nl}${base}${head}${serialize(value, ctx, base, true)}${ctx.nl}${outer}`);
  }
  const last = node.elems[n - 1];
  if (!elemsOnOwnLines(raw, node)) return splice(raw, last.end, last.end, `, ${head}${serialize(value, ctx, "", false)}`);
  const base = lineIndent(raw, last.start);
  return splice(raw, last.end, last.end, `,${ctx.nl}${base}${head}${serialize(value, ctx, base, true)}`);
}

function removeWithSeparator(raw, node, el) {
  const i = node.elems.indexOf(el);
  if (node.elems.length === 1) return splice(raw, node.start + 1, node.end - 1, "");
  if (i > 0) return splice(raw, node.elems[i - 1].end, el.end, "");
  return splice(raw, el.start, node.elems[1].start, "");
}

function replace(raw, ctx, node, el, value) {
  const multi = elemsOnOwnLines(raw, node);
  return splice(raw, el.value.start, el.value.end, serialize(value, ctx, multi ? lineIndent(raw, el.start) : "", multi));
}

function stillJson(text) {
  JSON.parse(text);
  return text;
}

const sameValue = (raw, el, value) => JSON.stringify(JSON.parse(raw.slice(el.value.start, el.value.end))) === JSON.stringify(value);
const dupKey = (node, el) => node.type === "object" && node.elems.filter((e) => e.key === el.key).length > 1;

function editLast(raw, { ctx, node, el, path, value }) {
  if (value === undefined) {
    const out = stillJson(removeWithSeparator(raw, node, el));
    return dupKey(node, el) ? editConfig(out, path, undefined) : out;
  }
  if (sameValue(raw, el, value)) return raw;
  return stillJson(replace(raw, ctx, node, el, value));
}

export function assertJson(raw) {
  spanTree(raw);
}

export function editConfig(raw, path, value) {
  if (!Array.isArray(path) || path.length === 0) throw new Error("empty path");
  const root = spanTree(raw);
  if (root.type !== "object") throw new Error("not a JSON object");
  const ctx = fileStyle(raw);
  let node = root;
  for (let d = 0; d < path.length; d++) {
    const el = child(node, path[d]);
    if (!el) return value === undefined ? raw : stillJson(insert(raw, ctx, node, path[d], missingTail(path.slice(d + 1), value)));
    if (d === path.length - 1) return editLast(raw, { ctx, node, el, path, value });
    node = el.value;
  }
  return raw;
}
