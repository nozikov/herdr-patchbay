import { execFileSync } from 'node:child_process';
import { closeSync, existsSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const EXEMPT = [/^mods\/patchbay(-ports|-disk|-notices|-code)?\/lib\/locales\/[^/]+\.js$/, /(^|\/)test\/fixtures\//];
export const TESTS = [/(^|\/)test\//];
const NODE_SHEBANG = /^#!.*\bnode\b/;

export const ENTRY_FOLDERS = ['chat', 'code', 'files', 'disk', 'ports', 'notices'];
export const OWN_PACKAGES = ['usage-limits', 'issues'];
export const EXCLUDED = [...ENTRY_FOLDERS, ...OWN_PACKAGES, 'node_modules', '.claude', '.worktrees', '.superpowers'];
const isExcluded = (path) => EXCLUDED.some((dir) => path.startsWith(`${dir}/`));
export const VENDORED = ['mods/*/vendor'];
const VENDOR_PATH = /^mods\/[^/]+\/vendor\//;
export const isVendored = (path) => VENDOR_PATH.test(path);

function firstLineOrEmpty(path) {
  let fd;
  try { fd = openSync(path, 'r'); } catch { return ''; }
  try {
    const buffer = Buffer.alloc(128);
    const read = readSync(fd, buffer, 0, buffer.length, 0);
    return buffer.toString('utf8', 0, read).split('\n')[0];
  } catch { return ''; } finally { closeSync(fd); }
}

function kindOf(path) {
  if (EXEMPT.some((re) => re.test(path))) return 'exempt';
  return TESTS.some((re) => re.test(path)) ? 'test' : 'code';
}

const BIN_SCRIPT = /^mods\/[^/]+\/bin\/[^/.]+$/;
const isNodeScript = (root, path) => BIN_SCRIPT.test(path) && NODE_SHEBANG.test(firstLineOrEmpty(join(root, path)));

function isSource(root, path) {
  return /\.m?js$/.test(path) || isNodeScript(root, path);
}

const isFile = (root, path) => {
  try { return statSync(join(root, path)).isFile(); } catch { return false; }
};

function binEntries(root) {
  const mods = join(root, 'mods');
  if (!existsSync(mods)) return [];
  return readdirSync(mods).sort().flatMap((mod) => {
    const dir = join(mods, mod, 'bin');
    if (!existsSync(dir)) return [];
    return readdirSync(dir).map((name) => `mods/${mod}/bin/${name}`).filter((path) => isFile(root, path)).sort();
  });
}

export const binScripts = (root) => binEntries(root).filter((path) => isNodeScript(root, path));

export const binOthers = (root) => binEntries(root).filter((path) => !isNodeScript(root, path) && !/\.m?js$/.test(path));

function gitFiles(root) {
  const out = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return [...new Set(out.split('\0').filter(Boolean))].filter((path) => !isExcluded(path) && isFile(root, path));
}

export function sourceFiles(root) {
  return gitFiles(root).filter((path) => isSource(root, path)).map((path) => ({ path, kind: kindOf(path) }));
}

export const jsonFiles = (root) => gitFiles(root).filter((path) => path.endsWith('.json'));

const SCRIPT_ROOTS = /^(mods|tools)\//;
const scriptLang = (path) => {
  if (path.endsWith('.py')) return 'python';
  if (path.endsWith('.sh')) return 'shell';
  return path.endsWith('.html') && SCRIPT_ROOTS.test(path) ? 'html' : null;
};

const binLang = (root, path) => (/python/.test(firstLineOrEmpty(join(root, path))) ? 'python' : 'shell');

export function scriptFiles(root) {
  const known = new Set(gitFiles(root));
  const byName = [...known].map((path) => ({ path, lang: scriptLang(path) })).filter(({ lang }) => lang);
  const named = new Set(byName.map(({ path }) => path));
  const bins = binOthers(root)
    .filter((path) => known.has(path) && !named.has(path))
    .map((path) => ({ path, lang: binLang(root, path) }));
  return [...byName, ...bins];
}
