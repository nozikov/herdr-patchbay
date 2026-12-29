import { registerHooks } from 'node:module';

const here = (name) => new URL(name, import.meta.url).href;
const HOST = new Map([['herdr', here('./host.mjs')], ['gpui-kit', here('./kit.mjs')], ['gpui-base', here('./kit.mjs')], ['fs/promises', here('./files.mjs')]]);
const FROM_A_MOD = /\/mods\/[^/]+\//;

registerHooks({
  resolve(spec, context, next) {
    const url = HOST.get(spec);
    if (url && FROM_A_MOD.test(context.parentURL ?? '')) return { url, shortCircuit: true };
    return next(spec, context);
  },
});
