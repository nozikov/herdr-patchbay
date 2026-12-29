import { count, world } from './host.mjs';

const missing = (path) => Object.assign(new Error(`ENOENT: ${path}`), { code: 'ENOENT' });
const under = (dir) => (dir.endsWith('/') ? dir : `${dir}/`);

export async function readFile(path) {
  count('file', 'read');
  if (!world.files.has(path)) throw missing(path);
  return world.files.get(path);
}

export async function writeFile(path, text) {
  count('file', 'write');
  world.files.set(path, String(text));
}

export async function exists(path) {
  count('file', 'exists');
  if (world.files.has(path)) return true;
  const prefix = under(path);
  return [...world.files.keys()].some((file) => file.startsWith(prefix));
}

export async function readdir(dir) {
  count('file', 'readdir');
  const prefix = under(dir);
  const names = new Set();
  for (const file of world.files.keys()) if (file.startsWith(prefix)) names.add(file.slice(prefix.length).split('/')[0]);
  return [...names].sort();
}

export async function mkdir() {
  count('file', 'mkdir');
}

export async function unlink(path) {
  count('file', 'unlink');
  if (!world.files.delete(path)) throw missing(path);
}
