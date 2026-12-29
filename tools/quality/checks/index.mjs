import { atBase } from '../lib/git.mjs';
import { agentKindCollect, crossModCollect } from './arch.mjs';
import { commentsCollect } from './comments.mjs';
import { cyrillicCollect, tKeyCollect } from './i18n.mjs';

export const CHECKS = [
  { id: 'cross-mod-import', collect: crossModCollect, strict: true },
  { id: 'agent-kind-branch', collect: agentKindCollect, strict: true },
  { id: 't-key', collect: tKeyCollect, strict: true },
  { id: 'cyrillic-literal', collect: cyrillicCollect, strict: true },
  { id: 'no-comment', collect: commentsCollect, strict: true },
];

export const STRICT = new Set(CHECKS.filter((c) => c.strict).map((c) => c.id));

export function knownChecks(root) {
  const text = atBase(root, 'tools/quality/checks/index.mjs') ?? '';
  return new Set([...STRICT, ...[...text.matchAll(/id: '([\w-]+)'/g)].map((m) => m[1])]);
}
