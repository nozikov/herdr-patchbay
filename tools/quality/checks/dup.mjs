import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { bin } from '../lib/tools.mjs';
import { JSCPD_CONFIG as CONFIG, scannedFiles } from './copies.mjs';
import { hiddenSpans } from './copy-names.mjs';

const REPORT = 'jscpd-report.json';
const EMPTY = { duplicates: [] };

const blanked = (text, spans) => text.split('\n')
  .map((line, i) => (spans.some((span) => span.start <= i + 1 && i + 1 <= span.end) ? '' : line)).join('\n');

function writeHidden(root, tree, files) {
  const hidden = hiddenSpans(root, files);
  for (const path of files) {
    mkdirSync(dirname(join(tree, path)), { recursive: true });
    writeFileSync(join(tree, path), blanked(readFileSync(join(root, path), 'utf8'), hidden.get(path) ?? []));
  }
}

function run(jscpd, tree, out, files) {
  try {
    execFileSync(jscpd, ['--config', CONFIG, '--absolute', '--silent', '--no-tips', '--output', out, ...files],
      { cwd: tree, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
  } catch (error) {
    if (!existsSync(join(out, REPORT))) throw new Error(`quality: jscpd failed: ${error.stderr || error.message}`, { cause: error });
  }
}

function report(root) {
  const jscpd = bin(root, 'jscpd');
  const files = scannedFiles(root);
  if (files.length === 0) return { tree: root, ...EMPTY };
  let out;
  let tree;
  try {
    out = mkdtempSync(join(tmpdir(), 'jscpd-'));
    tree = realpathSync(mkdtempSync(join(tmpdir(), 'jscpd-tree-')));
    writeHidden(root, tree, files);
    run(jscpd, tree, out, files);
    return { tree, ...JSON.parse(readFileSync(join(out, REPORT), 'utf8')) };
  } finally {
    for (const dir of [out, tree]) if (dir) rmSync(dir, { recursive: true, force: true });
  }
}

const spot = (tree, file) => `${relative(tree, file.name)}:${file.start}-${file.end}`;

export function duplicatedLines(root) {
  const { tree, duplicates } = report(root);
  return {
    lines: duplicates.reduce((sum, clone) => sum + clone.lines, 0),
    clones: duplicates.map((d) => ({ a: spot(tree, d.firstFile), b: spot(tree, d.secondFile) })),
  };
}

const SHOWN = 10;

export function duplicationIssues(root, ceiling) {
  const { lines, clones } = duplicatedLines(root);
  if (lines > ceiling) {
    const first = clones.slice(0, SHOWN).map((c) => `  ${c.a} <-> ${c.b}`).join('\n');
    return [`duplication: ${lines} duplicated lines > ceiling ${ceiling}; extract a shared function (or mark an intentional copy in quality/copies.json). First clones:\n${first}`];
  }
  if (lines < ceiling) return [`duplication: ${lines} duplicated lines, lower the ceiling to ${lines} (npm run debt:shrink)`];
  return [];
}
