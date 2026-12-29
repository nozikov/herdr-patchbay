export const { ESLint, Linter } = await import('eslint').catch((error) => {
  throw new Error('quality: eslint is missing, run npm ci', { cause: error });
});

const BIN = /^mods\/[^/]+\/bin\//;

function parseOptions(path, visitor) {
  const sourceType = BIN.test(path) ? 'commonjs' : 'module';
  const plugin = { rules: { walk: { create: () => visitor } } };
  return {
    files: ['**'],
    languageOptions: { ecmaVersion: 'latest', sourceType },
    plugins: { arch: plugin },
    rules: { 'arch/walk': 'error' },
  };
}

function verified(path, text, visitor) {
  const linter = new Linter({ configType: 'flat' });
  const messages = linter.verify(text, parseOptions(path, visitor), { filename: 'probe.js' });
  const fatal = messages.find((m) => m.fatal);
  if (fatal) throw new Error(`quality: ${path}:${fatal.line} does not parse: ${fatal.message}`);
  return linter;
}

export function walk(path, text, visitor) {
  verified(path, text, visitor);
}

export function commentTokens(path, text) {
  return verified(path, text, {}).getSourceCode().getAllComments();
}

export function program(path, text) {
  const source = verified(path, text, {}).getSourceCode();
  return { body: source.ast.body, text: source.text };
}

export function stringOf(node) {
  if (node?.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node?.type === 'TemplateLiteral' && node.expressions.length === 0) return node.quasis[0].value.cooked;
  return null;
}
