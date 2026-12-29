import { registerHooks } from "node:module";
const HOST_STUB = new URL("./ui.mjs", import.meta.url).href;
const HOST_MODULES = new Set(["gpui-kit", "gpui-base", "herdr"]);
registerHooks({
  resolve(spec, ctx, next) {
    if (HOST_MODULES.has(spec)) return { url: HOST_STUB, shortCircuit: true };
    return next(spec, ctx);
  },
});
