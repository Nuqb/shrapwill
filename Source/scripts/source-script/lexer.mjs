// Tokenizer for the C-like effect host scripts (a small AngelScript dialect).
// Comments are dropped, `#ifdef PLATFORM_MOBILE` blocks keep their desktop branch and
// object-like `#define NAME tokens` macros are expanded at token level.

const punctuators = [
  '<<=',
  '>>=',
  '++',
  '--',
  '+=',
  '-=',
  '*=',
  '/=',
  '%=',
  '&=',
  '|=',
  '^=',
  '==',
  '!=',
  '<=',
  '>=',
  '&&',
  '||',
  '<<',
  '>>',
  '::',
  '->',
  '+',
  '-',
  '*',
  '/',
  '%',
  '=',
  '<',
  '>',
  '!',
  '~',
  '&',
  '|',
  '^',
  '?',
  ':',
  ';',
  ',',
  '.',
  '(',
  ')',
  '[',
  ']',
  '{',
  '}',
  '@',
];
const numberPattern = /^(?:0[xX][0-9a-fA-F]+|(?:\d+\.\d*|\.\d+|\d+)(?:[eE][+-]?\d+)?)[fFuUlL]*/;

/** Decodes a base64-encoded script file; plain text passes through. */
export function decodeScript(text) {
  const clean = text.replace(/^﻿/, '');
  if (/^[\w+/=\s]+$/.test(clean)) {
    const candidate = Buffer.from(clean.replace(/\s/g, ''), 'base64').toString('utf8');
    if (/Running\s*\(|NewCustomizeParameter|GetSequenceFrameSpecificIndex|FUNCNAME/.test(candidate))
      return normalize(candidate);
  }
  return normalize(clean);
}
const normalize = (text) => text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');

export function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, (match) => match.replace(/[^\n]/g, ' '));
}

/** Resolves #ifdef/#else/#endif (no symbol is defined: desktop host) and collects #defines. */
function preprocess(text) {
  const defines = new Map();
  const stack = [];
  const lines = stripComments(text).split('\n');
  const active = () => stack.every((entry) => entry.active);
  const kept = lines.map((line) => {
    const directive = line.match(/^\s*#\s*(\w+)\s*(.*)$/);
    if (!directive) return active() ? line : '';
    const [, name, rest] = directive;
    if (name === 'ifdef' || name === 'ifndef') {
      const defined = defines.has(rest.trim());
      stack.push({ active: name === 'ifdef' ? defined : !defined });
    } else if (name === 'else') stack.at(-1).active = !stack.at(-1).active;
    else if (name === 'endif') stack.pop();
    else if (name === 'define' && active()) {
      const match = rest.match(/^(\w+)(\s+(.*))?$/);
      if (!match || rest.match(/^\w+\(/)) throw new ScriptError('function-like macro');
      defines.set(match[1], tokenize(match[3] ?? '', new Map()));
    } else if (active()) throw new ScriptError(`directive #${name}`);
    return '';
  });
  return { text: kept.join('\n'), defines };
}

export class ScriptError extends Error {
  constructor(reason) {
    super(reason);
    this.reason = reason;
  }
}

function readToken(text, at) {
  const rest = text.slice(at);
  const word = rest.match(/^[A-Za-z_]\w*/);
  if (word) return { type: 'name', value: word[0] };
  const number = rest.match(numberPattern);
  if (number) return { type: 'number', value: number[0] };
  if (rest[0] === '"') {
    const string = rest.match(/^"(?:[^"\\\n]|\\.)*"/);
    if (!string) throw new ScriptError('unterminated string');
    return { type: 'string', value: JSON.parse(string[0]), length: string[0].length };
  }
  const punctuator = punctuators.find((item) => rest.startsWith(item));
  if (punctuator) return { type: 'punct', value: punctuator };
  throw new ScriptError(`unexpected character ${JSON.stringify(rest[0])}`);
}

function tokenize(text, defines) {
  const tokens = [];
  let at = 0;
  let line = 1;
  while (at < text.length) {
    const space = text.slice(at).match(/^\s+/);
    if (space) {
      line += (space[0].match(/\n/g) || []).length;
      at += space[0].length;
      continue;
    }
    const token = readToken(text, at);
    at += token.length ?? token.value.length;
    delete token.length;
    if (token.type === 'name' && defines.has(token.value))
      tokens.push(...defines.get(token.value).map((item) => ({ ...item, line })));
    else tokens.push({ ...token, line });
  }
  return tokens;
}

/** Tokens of a decoded script with comments, conditionals and object macros resolved. */
export function lex(source) {
  const { text, defines } = preprocess(normalize(source).replace(/﻿/g, ''));
  const tokens = tokenize(text, defines);
  tokens.push({ type: 'eof', value: '', line: Infinity });
  return tokens;
}
