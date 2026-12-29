import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";

const ROOT = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, ROOT), "utf8");
const COPIES = JSON.parse(read("quality/copies.json"));
const STATUS_LINE_TEXT = "patchbay-tabs";
const SHARED_BLOCKS = { "status-button": "ui/status-button.js", "popup-place": "lib/popup.js", "status-popup": "ui/popup-frame.js" };

function statusRowMods() {
  const mods = new Set();
  const walk = (n) => {
    if (n?.id === "status-row") for (const c of n.children ?? []) if (c.content?.mod?.startsWith("patchbay-")) mods.add(c.content.mod);
    (n?.children ?? []).forEach(walk);
  };
  for (const f of readdirSync(new URL("layouts/", ROOT)).filter((x) => x.endsWith(".json"))) walk(JSON.parse(read(`layouts/${f}`)));
  mods.delete(STATUS_LINE_TEXT);
  return [...mods];
}

const ORIGIN = "patchbay-ports";
const carries = (id, path) => {
  const entry = COPIES.find((e) => e.id === id);
  return Boolean(entry) && entry.copies.some((c) => (typeof c === "string" ? c : c.path) === path);
};
const builtFrom = (mod, id, file) => (mod === ORIGIN ? existsSync(new URL(`mods/${mod}/${file}`, ROOT)) : carries(id, `mods/${mod}/${file}`));

test("every Patchbay button in the status line is the shared status button and opens its popup by the shared rule and draws it in the shared frame, so a second press closes it, spacing, look and place are the same", () => {
  const mods = statusRowMods();
  assert.ok(mods.includes(ORIGIN));
  for (const mod of mods) {
    for (const [id, file] of Object.entries(SHARED_BLOCKS)) {
      assert.ok(builtFrom(mod, id, file), `${mod}: build its button from mods/${ORIGIN}/${file} (copy it and list mods/${mod}/${file} in the "${id}" entry of quality/copies.json, original mods/${ORIGIN}/${file}, names: its top-level declarations)`);
    }
    const uses = readdirSync(new URL(`mods/${mod}/ui/`, ROOT)).some((f) => /statusButton\(/.test(read(`mods/${mod}/ui/${f}`)) && f !== "status-button.js");
    assert.ok(uses, `${mod}: draw the button with statusButton(...)`);
    const framed = readdirSync(new URL(`mods/${mod}/ui/`, ROOT)).some((f) => f !== "popup-frame.js" && /popupFrame\(/.test(read(`mods/${mod}/ui/${f}`)));
    assert.ok(framed, `${mod}: draw its popup inside popupFrame(...) with popupHead(...), so it looks like the others`);
    const main = read(`mods/${mod}/main.js`);
    assert.match(main, /closedJustNow\(/, `${mod}: its press checks closedJustNow, so the press that closed the popup does not reopen it`);
    assert.match(main, /viewport_size/, `${mod}: place its popup with the window's viewport, so it stands at the work area's right edge`);
  }
});
