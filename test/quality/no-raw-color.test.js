import { test } from 'node:test';
const { RuleTester } = await import('eslint').catch((error) => {
  throw new Error('quality: eslint is missing, run npm ci', { cause: error });
});
import plugin from '../../tools/quality/eslint-rules/index.mjs';

const rule = plugin.rules['no-raw-color'];
const tester = new RuleTester({ languageOptions: { ecmaVersion: 'latest', sourceType: 'module' } });
const error = { messageId: 'raw' };

test('quality/no-raw-color: colours come from tk.color / ui.color; exempt are tokens.js, a lib.js FALLBACK and fully transparent (no colour); a template with ${} is judged by its head', () => {
  tester.run('no-raw-color', rule, {
    valid: [
      { code: 'const c = tk.color.fg;', filename: 'mods/patchbay/ui/kit.js' },
      { code: 'const c = ui.color.acc;', filename: 'mods/patchbay-chat/main.js' },
      { code: 'const FALLBACK = Object.freeze({ color: Object.freeze({ fg: "#dfe1e5" }) });', filename: 'mods/x/lib.js' },
      { code: 'export const FALLBACK = Object.freeze({ color: { acc: "#548af7", tint: `rgba(1,2,3,0.5)` } });', filename: 'mods/patchbay-pane/lib.js' },
      { code: 'const LIGHT = { fg: "#141413" }; export const x = "rgb(1,2,3)";', filename: 'mods/patchbay/lib/tokens.js' },
      { code: 'const DARK = { fg: "#dfe1e5" };', filename: '/abs/checkout/mods/patchbay/lib/tokens.js' },
      { code: 'const NO_LINE = "#00000000";', filename: 'mods/patchbay/ui/kit.js' },
      { code: 'const CLEAR = "#0000";', filename: 'mods/patchbay-tabs/main.js' },
      { code: 'const id = "#tab"; const n = "#12"; const s = "a #fff b";', filename: 'mods/patchbay/ui/kit.js' },
      { code: 'const t = `#${hex}`;', filename: 'mods/patchbay/ui/kit.js' },
    ],
    invalid: [
      { code: 'const c = "#fff";', filename: 'mods/patchbay/ui/kit.js', errors: [error] },
      { code: 'const c = "#FFFFFF80";', filename: '/abs/checkout/mods/patchbay/ui/kit.js', errors: [error] },
      { code: 'const c = `rgb(1,2,3)`;', filename: 'mods/patchbay/ui/kit.js', errors: [error] },
      { code: 'const c = `HSLA(${h}, 50%, 50%, 1)`;', filename: 'mods/patchbay-chat/main.js', errors: [error] },
      { code: 'const c = "rgba(0,0,0,0.5)";', filename: 'mods/patchbay-files/main.js', errors: [error] },
    ],
  });
});

test('quality/no-raw-color: only the FALLBACK subtree is exempt in a lib.js, not the whole file, and not FALLBACK in another file', () => {
  tester.run('no-raw-color', rule, {
    valid: [],
    invalid: [
      { code: 'const FALLBACK = { fg: "#dfe1e5" }; const X = "#abc";', filename: 'mods/x/lib.js', errors: [error] },
      { code: 'const FALLBACK = { fg: "#dfe1e5" };', filename: 'mods/x/main.js', errors: [error] },
    ],
  });
});
