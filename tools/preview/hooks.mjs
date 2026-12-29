import { registerHooks } from "node:module";
const DOM_STUB_URL = new URL("./dom-stub.mjs", import.meta.url).href;
const STUBBED_IMPORTS = new Set(["gpui-kit", "gpui-base", "herdr"]);
registerHooks({
  resolve(spec, ctx, next) {
    if (STUBBED_IMPORTS.has(spec)) return { url: DOM_STUB_URL, shortCircuit: true };
    return next(spec, ctx);
  },
});
