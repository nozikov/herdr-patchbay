import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { sourceFiles } from '../../tools/quality/lib/files.mjs';
import { measure } from '../../tools/quality/checks/size.mjs';
import { scannedFiles } from '../../tools/quality/checks/copies.mjs';
import { CHECKS } from '../../tools/quality/checks/index.mjs';

const BIG = `${Array.from({ length: 320 }, (_, i) => `export const v${i} = ${i};`).join('\n')}\n`;

function repo(files) {
  const dir = mkdtempSync(join(tmpdir(), 'vendor-'));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  execFileSync('git', ['init', '-q'], { cwd: dir });
  return dir;
}

test('vendor: still a code source for the finding checks, but out of the size limit and the duplication scan', () => {
  const vendored = 'mods/m/vendor/lib/big.js';
  const dir = repo({ [vendored]: BIG, 'mods/m/vendor/lib/cross.js': "import x from '../../../other/a.js';\nexport default x;\n" });
  try {
    assert.equal(sourceFiles(dir).find((f) => f.path === vendored)?.kind, 'code');
    assert.equal(measure(dir)[vendored], undefined);
    assert.equal(scannedFiles(dir).includes(vendored), false);
    const cross = CHECKS.find((c) => c.id === 'cross-mod-import').collect(dir);
    assert.ok(cross.some((f) => f.file === 'mods/m/vendor/lib/cross.js'), JSON.stringify(cross));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
