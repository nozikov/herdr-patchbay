import "./stubs/hooks.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { H, resetHost } from "./stubs/ui.mjs";

const { default: Patchbay } = await import("../main.js");
const { SAFETY } = await import("../roles/shared.js");

test("the patchbay layout has no footer block: tasks, ideas, history and settings are the panel column's bottom group", async () => {
  const { readFileSync } = await import("node:fs");
  const layout = JSON.parse(readFileSync(new URL("../../../layouts/patchbay.json", import.meta.url), "utf8"));
  const roles = [];
  const walk = (n) => { if (n?.content?.props?.role) roles.push(n.content.props.role); (n?.children ?? []).forEach(walk); };
  walk(layout.root ?? layout);
  assert.ok(!roles.includes("footer"));
  const stripe = (function find(n) { return n?.id === "stripe" ? n : (n?.children ?? []).map(find).find(Boolean); })(layout.root ?? layout);
  assert.deepEqual(stripe.content, { mod: "patchbay-tabs", props: { stripe: true } });
});

test("the title block reads config.json again every SAFETY, so a language changed elsewhere shows without a signal", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pb-footer-"));
  const config = join(dir, "data", "patchbay", "config.json");
  mkdirSync(join(dir, "data", "patchbay"), { recursive: true });
  try {
    for (const role of ["brand"]) {
      writeFileSync(config, JSON.stringify({ language: "en", worlds: [] }));
      resetHost({ appHome: dir, home: "/h", props: { role } });
      const spawned = [], timers = [];
      const mkcx = () => ({ spawn: (f) => { const p = f(mkcx()); spawned.push(p); return p; },
        timer: { every(ms, f) { timers.push([ms, f]); }, after() {} }, notify() {}, sleep: async () => {}, stop_propagation() {} });
      const settle = async () => { while (spawned.length) await Promise.all(spawned.splice(0)); };
      const v = new Patchbay();
      v.init({}, mkcx());
      await settle();
      assert.equal(v.config.language, "en", role);
      writeFileSync(config, JSON.stringify({ language: "ru", worlds: [] }));
      for (const [ms, f] of timers) if (ms === SAFETY) f(mkcx());
      await settle();
      assert.equal(v.config.language, "ru", role);
    }
  } finally { rmSync(dir, { recursive: true }); }
});

test("the title block sets no timer of its own for a changed config: the redraw a saved config's signal brings reads it, on the next turn", async () => {
  const dir = mkdtempSync(join(tmpdir(), "pb-brand-"));
  const config = join(dir, "data", "patchbay", "config.json");
  mkdirSync(join(dir, "data", "patchbay"), { recursive: true });
  try {
    writeFileSync(config, JSON.stringify({ language: "en", worlds: [] }));
    resetHost({ appHome: dir, home: "/h", props: { role: "brand" } });
    const spawned = [], every = [], after = [];
    const mkcx = () => ({ spawn: (f) => { const p = f(mkcx()); spawned.push(p); return p; },
      timer: { every(ms, f) { every.push([ms, f]); }, after(ms, f) { after.push([ms, f]); } }, notify() {}, sleep: async () => {}, stop_propagation() {} });
    const settle = async () => { while (spawned.length) await Promise.all(spawned.splice(0)); };
    const v = new Patchbay();
    v.init({}, mkcx());
    await settle();
    assert.deepEqual(every.map(([ms]) => ms), [SAFETY]);
    v.render();
    assert.deepEqual(after, [], "no new signal, nothing to read");
    writeFileSync(config, JSON.stringify({ language: "ru", worlds: [] }));
    H.shared["patchbay.config"] = { at: Date.now() };
    v.render();
    assert.deepEqual(after.map(([ms]) => ms), [0]);
    after[0][1](mkcx());
    await settle();
    assert.equal(v.config.language, "ru");
  } finally { rmSync(dir, { recursive: true }); }
});
