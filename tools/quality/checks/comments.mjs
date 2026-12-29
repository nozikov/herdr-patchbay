import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { commentTokens } from '../lib/ast.mjs';
import { scriptFiles, sourceFiles } from '../lib/files.mjs';
import { htmlComments } from './html-comments.mjs';
import { shellComments } from './shell-comments.mjs';

export { htmlComments, shellComments };

const CHECK = 'no-comment';
const FIX = 'say it in code: a name, a constant, a small function; a reason the code cannot say becomes a test named by it; architecture goes to docs/';

export function jsComments(path, text) {
  return commentTokens(path, text)
    .filter((comment) => comment.type !== 'Shebang')
    .map((comment) => ({ line: comment.loc.start.line, text: comment.value }));
}

const finding = (file, comment) => ({
  file,
  line: comment.line,
  check: CHECK,
  message: 'a comment in the code',
  fix: FIX,
});

const PYTHON_SCRIPT = [
  'import io, json, sys, tokenize',
  'text = sys.stdin.read()',
  'found = [[t.start[0], t.string[1:]] for t in tokenize.generate_tokens(io.StringIO(text).readline) if t.type == tokenize.COMMENT]',
  'print(json.dumps(found))',
].join('\n');

export function pythonComments(text) {
  const run = spawnSync('python3', ['-I', '-c', PYTHON_SCRIPT], { input: text, encoding: 'utf8' });
  if (run.error) throw new Error(`quality: python3 is needed to read comments in .py files (${run.error.message})`);
  if (run.status !== 0) throw new Error(`quality: python3 could not tokenize a file: ${run.stderr.trim()}`);
  return JSON.parse(run.stdout)
    .filter(([line, body]) => !(line === 1 && body.startsWith('!')))
    .map(([line, body]) => ({ line, text: body }));
}

const READERS = { shell: shellComments, python: pythonComments, html: htmlComments };

function readScript(lang, path, text) {
  try {
    return READERS[lang](text);
  } catch (error) {
    throw new Error(`quality: ${path}: ${error.message}`, { cause: error });
  }
}

export function commentsCollect(root) {
  const javascript = sourceFiles(root).flatMap(({ path }) => {
    const text = readFileSync(join(root, path), 'utf8');
    return jsComments(path, text).map((comment) => finding(path, comment));
  });
  const scripts = scriptFiles(root).flatMap(({ path, lang }) => {
    const text = readFileSync(join(root, path), 'utf8');
    return readScript(lang, path, text).map((comment) => finding(path, comment));
  });
  return [...javascript, ...scripts];
}
