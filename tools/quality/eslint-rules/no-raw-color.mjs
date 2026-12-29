const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const FUNC = /^(rgb|hsl)a?\(/i;
const TRANSPARENT = new Set(['#0000', '#00000000']);
const TOKENS = /(^|\/)mods\/patchbay\/lib\/tokens\.js$/;
const LIB = /(^|\/)mods\/[^/]+\/lib\.js$/;

const isColor = (text) => !TRANSPARENT.has(text.toLowerCase()) && (HEX.test(text) || FUNC.test(text));

function checkedText(node) {
  if (node.type === 'Literal') return typeof node.value === 'string' ? node.value : null;
  const head = node.quasis[0].value.cooked ?? '';
  return node.expressions.length === 0 || FUNC.test(head) ? head : null;
}

const inFallback = (ancestors) => ancestors.some((a) => a.type === 'VariableDeclarator' && a.id.type === 'Identifier' && a.id.name === 'FALLBACK');

export default {
  meta: {
    type: 'problem',
    docs: { description: 'Colours only from the design tokens (tk.color / ui.color), never as literals' },
    schema: [],
    messages: { raw: 'raw colour {{text}}: take the colour from tk.color / ui.color (mods/patchbay/lib/tokens.js; a new shade is a new token)' },
  },
  create(context) {
    const file = context.filename.replaceAll('\\', '/');
    if (TOKENS.test(file)) return {};
    const lib = LIB.test(file);
    const check = (node) => {
      const text = checkedText(node);
      if (text === null || !isColor(text)) return;
      if (lib && inFallback(context.sourceCode.getAncestors(node))) return;
      context.report({ node, messageId: 'raw', data: { text } });
    };
    return { Literal: check, TemplateLiteral: check };
  },
};
