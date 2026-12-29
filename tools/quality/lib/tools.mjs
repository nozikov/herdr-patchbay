import { existsSync } from 'node:fs';
import { join } from 'node:path';

export function bin(root, name) {
  const path = join(root, 'node_modules', '.bin', name);
  if (!existsSync(path)) throw new Error(`quality: ${name} is missing, run npm ci`);
  return path;
}
