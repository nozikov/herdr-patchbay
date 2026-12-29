import { execFileSync } from 'node:child_process';

function git(root, args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 256 * 1024 * 1024 });
}

export function baseRef(root) {
  const ref = process.env.QUALITY_BASE_REF ?? 'main';
  try {
    const sha = git(root, ['merge-base', 'HEAD', ref]).trim();
    if (sha) return sha;
  } catch {}
  throw new Error("quality: can't find the base commit; set QUALITY_BASE_REF");
}

export function atBase(root, file) {
  try {
    return git(root, ['show', `${baseRef(root)}:${file}`]);
  } catch (error) {
    if (/does not exist|exists on disk, but not in|bad object/.test(String(error.stderr))) return null;
    throw error;
  }
}

export function renames(root) {
  const fields = git(root, ['diff', '-M', '--name-status', '-z', baseRef(root)]).split('\0');
  const moved = new Map();
  let i = 0;
  while (fields[i]) {
    const status = fields[i];
    if (status.startsWith('R')) moved.set(fields[i + 2], fields[i + 1]);
    i += /^[RC]/.test(status) ? 3 : 2;
  }
  return moved;
}
