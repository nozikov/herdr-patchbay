import { commentTokens } from '../lib/ast.mjs';

const HTML_PIECE = /<!--[\s\S]*?(?:-->|$)|<(script|style)\b([^>]*)>([\s\S]*?)(?:<\/\1\s*>|$)/gi;
const SCRIPT_TYPE = /(?:^|\s)type\s*=\s*(?!["']{2}|["']?(?:module\b|(?:text|application)\/(?:javascript|ecmascript)\b))/i;

const lineAt = (text, index) => text.slice(0, index).split('\n').length;

function skipString(body, from) {
  const quote = body[from];
  let i = from + 1;
  while (i < body.length && body[i] !== quote) i += body[i] === '\\' ? 2 : 1;
  return i + 1;
}

function cssComments(body) {
  const found = [];
  let i = 0;
  while (i < body.length) {
    if (body[i] === '"' || body[i] === "'") {
      i = skipString(body, i);
    } else if (body.startsWith('/*', i)) {
      const end = body.indexOf('*/', i + 2);
      const stop = end < 0 ? body.length : end;
      found.push({ line: lineAt(body, i), text: body.slice(i + 2, stop) });
      i = stop + 2;
    } else i++;
  }
  return found;
}

function scriptComments(body, opened) {
  try {
    return commentTokens('script.js', body)
      .filter((comment) => comment.type !== 'Shebang')
      .map((comment) => ({ line: comment.loc.start.line, text: comment.value }));
  } catch (error) {
    throw new Error(`<script> opened at line ${opened} does not parse: ${error.message.replace(/^quality: [^:]+:\d+ /, '')}`, { cause: error });
  }
}

function innerComments(match, opened) {
  if (match[1].toLowerCase() === 'style') return cssComments(match[3]);
  return SCRIPT_TYPE.test(match[2]) ? [] : scriptComments(match[3], opened);
}

function pieceComments(text, match) {
  if (match[0].startsWith('<!--')) {
    const line = lineAt(text, match.index);
    if (!match[0].endsWith('-->')) throw new Error(`unterminated <!-- opened at line ${line}`);
    return [{ line, text: match[0].slice(4) }];
  }
  const bodyAt = match.index + match[0].indexOf('>') + 1;
  const opened = lineAt(text, match.index);
  return innerComments(match, opened).map(({ line, text: body }) => ({ line: line + lineAt(text, bodyAt) - 1, text: body }));
}

export function htmlComments(text) {
  return [...text.matchAll(HTML_PIECE)].flatMap((match) => pieceComments(text, match));
}
