import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const VENDOR = join(ROOT, 'mods/patchbay-chat/vendor/pele');
const PKG = join(ROOT, 'node_modules/pele');

const walk = (dir) => readdirSync(dir, { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));

test('every vendored Pele file equals its source in node_modules/pele', () => {
  assert.ok(existsSync(PKG), 'node_modules/pele is missing: run npm ci');
  const pinned = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).devDependencies.pele;
  const files = walk(VENDOR).map((f) => relative(VENDOR, f).split('\\').join('/'));
  assert.ok(files.includes('core.js') && files.includes('LICENSE') && files.includes('VERSION'));
  for (const f of files) {
    const own = readFileSync(join(VENDOR, f));
    if (f === 'VERSION') {
      assert.ok(own.toString('utf8').startsWith(`Pele ${pinned} `), 'VERSION names the pinned version');
      continue;
    }
    const src = f === 'LICENSE' ? join(PKG, 'LICENSE') : join(PKG, 'dist/esm', f);
    assert.ok(existsSync(src), `${f}: no such file in node_modules/pele`);
    assert.ok(own.equals(readFileSync(src)), `${f} differs from node_modules/pele: run npm run vendor:pele`);
  }
});

const CHAT = join(ROOT, 'mods/patchbay-chat');
const PELE_IMPORT = /(?:from\s*|import\s*\(\s*|import\s+)["']([^"']*pele[^"']*)["']/g;

test('a mod cannot import from node_modules at run time, so the chat imports Pele only by ./vendor/pele/ paths that exist', () => {
  const sources = walk(CHAT).filter((f) => f.endsWith('.js') && !f.startsWith(VENDOR) && !f.includes('/node_modules/'));
  const imported = sources.flatMap((f) => [...readFileSync(f, 'utf8').matchAll(PELE_IMPORT)].map((m) => [f, m[1]]));
  assert.ok(imported.some(([, spec]) => spec === './vendor/pele/core.js'));
  for (const [file, spec] of imported) {
    assert.match(spec, /^(\.\.?\/)+vendor\/pele\//, `${relative(ROOT, file)} imports ${spec}`);
    assert.ok(existsSync(resolve(join(file, '..'), spec)), `${relative(ROOT, file)}: ${spec} does not exist`);
  }
});
