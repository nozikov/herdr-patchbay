import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { resetSection, editHerdrSettings, SECTION_IDS } from "../lib/settings.js";
import { editConfig } from "../lib/json-edit.js";

const NOTHING_IN_CONFIG = new Set(["secrets"]);

const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const NEXT = { number: (v) => v + 1, string: (v) => `${v}x`, boolean: (v) => !v };
const next = (v) => NEXT[typeof v]?.(v) ?? 0;

function everyNode(value, path = [], out = []) {
  out.push({ path, value });
  if (Array.isArray(value)) value.forEach((v, i) => everyNode(v, [...path, i], out));
  else if (isObj(value)) for (const [k, v] of Object.entries(value)) everyNode(v, [...path, k], out);
  return out;
}

function changedSpan(input, out) {
  let keep = 0;
  while (keep < input.length && keep < out.length && input[keep] === out[keep]) keep++;
  let tail = 0;
  while (tail < input.length - keep && tail < out.length - keep && input[input.length - 1 - tail] === out[out.length - 1 - tail]) tail++;
  return { keep, tail, mid: out.slice(keep, out.length - tail) };
}

function run(variant, op, path, fn, input) {
  try {
    const out = fn();
    return out === input ? { variant, op, path, unchanged: true } : { variant, op, path, out: changedSpan(input, out) };
  } catch (e) { return { variant, op, path, throws: e.message }; }
}

function editCases(name, raw, stride = 1) {
  const cases = [];
  const edit = (op, path, value) => cases.push(run(name, op, path, () => editConfig(raw, path, value), raw));
  let tree;
  try { tree = JSON.parse(raw); } catch { tree = {}; }
  for (const { path, value } of everyNode(tree).filter((_, i) => i % stride === 0)) {
    const leaf = value === null || typeof value !== "object";
    if (leaf && path.length) {
      edit("set", path, next(value));
      edit("remove", path, undefined);
      edit("same", path, value);
    }
    if (isObj(value)) edit("add-key", [...path, "zz"], 1);
    if (Array.isArray(value)) {
      edit("push", [...path, value.length], 1);
      edit("past-end", [...path, value.length + 1], 1);
    }
  }
  for (const id of [...SECTION_IDS.filter((x) => !NOTHING_IN_CONFIG.has(x)), "nope"]) cases.push(run(name, "reset", [id], () => resetSection(raw, id), raw));
  return cases;
}

function herdrCases() {
  const base = fixture("herdr-settings.json");
  const variants = { herdr: base, "herdr-empty": "{}\n", "herdr-crlf": base.replaceAll("\n", "\r\n") };
  const edits = [{ appearance: "system" }, { appearance: "light" }, { appearance: "dark" }, { sounds: { enabled: false } },
    { sounds: { done: "/a.mp3", blocked: null } }, { sounds: { x: 1 } }, { sounds: { done: "" } }];
  return Object.entries(variants).flatMap(([name, raw]) =>
    edits.map((e) => run(name, "herdr", [JSON.stringify(e)], () => editHerdrSettings(raw, e), raw)));
}

const LAYOUT_ONLY_VARIANT_STRIDE = 7;
const FOLDED_STRIDE = 7;
const STRIDE = { asis: 1, crlf: 3, tab: LAYOUT_ONLY_VARIANT_STRIDE, oneline: LAYOUT_ONLY_VARIANT_STRIDE, empty: 1, dup: 1, folded: FOLDED_STRIDE };

function withWhatWorldsResetRemoves(raw) {
  const cfg = JSON.parse(raw);
  cfg.worlds[0].collapsed = true;
  cfg.worlds[0].projects[0].grouping = "always";
  return JSON.stringify(cfg, null, 2);
}

export function snapshot() {
  const raw = fixture("owner-config.json");
  const variants = {
    asis: raw, crlf: raw.replaceAll("\n", "\r\n"), tab: JSON.stringify(JSON.parse(raw), null, "\t"),
    oneline: JSON.stringify(JSON.parse(raw)), folded: withWhatWorldsResetRemoves(raw), empty: "{}\n", dup: '{"a": 1, "a": 2}',
  };
  return [...Object.entries(variants).flatMap(([name, text]) => editCases(name, text, STRIDE[name])), ...herdrCases()];
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.stdout.write(JSON.stringify(snapshot()));
