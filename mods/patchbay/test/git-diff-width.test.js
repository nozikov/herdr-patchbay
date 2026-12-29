import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { state, reset } from "./stubs/ui.mjs";
import { tokens } from "../lib/tokens.js";
import { t } from "../lib/i18n.js";

const { diffPanel } = await import("../ui/git-diff.js");
const tk = tokens(true);
const tr = (k, p) => t("en", k, p);
const h = new Proxy({}, { get: () => () => {} });
const LONG = "x".repeat(400);
const same = (n) => ({ n, text: LONG, kind: "same" });
const blocks = [{ rows: [{ left: same(1), right: same(1) }, { left: { n: 2, text: LONG, kind: "del" }, right: { n: 2, text: "y", kind: "add" } }] },
  { gap: 40 }, { rows: [{ left: same(43), right: same(43) }] }];
const model = (mode) => ({ file: { path: "a.md", index: 1, count: 1 }, left: "aaaaaaaa", right: "bbbbbbbb", changes: 1, mode, blocks, at: 0 });
const widthCalls = () => state.calls.filter((c) => c[0] === "w_full").length;

test("Herdr lays a virtual list's item out at its own width, so every diff row and every unchanged-lines row asks for the full list width: a long left line cannot push the right side away", () => {
  for (const mode of ["split", "unified"]) {
    reset();
    diffPanel(model(mode), tk, tr, h, true);
    const rows = mode === "split" ? 4 : 5;
    assert.ok(widthCalls() >= rows, `${mode}: ${widthCalls()} rows ask for the full width, expected ${rows}`);
  }
});
