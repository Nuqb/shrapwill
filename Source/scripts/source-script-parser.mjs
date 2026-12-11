// Parser for the C-like host scripts (.effect) that drive multi-stage effects.
// It only builds a syntax tree; scripts are never executed by the application.
export class CompileError extends Error {}
export const fail = (reason) => {
  throw new CompileError(reason);
};

const KEYWORDS = new Set([
  'if',
  'else',
  'for',
  'while',
  'do',
  'return',
  'break',
  'continue',
  'switch',
  'case',
  'default',
  'true',
  'false',
]);
const QUALIFIERS = new Set(['const', 'static', 'inline', 'uniform', 'unsigned', 'signed']);
export const CAST_TYPES = new Set([
  'int',
  'float',
  'double',
  'bool',
  'uint',
  'long',
  'short',
  'char',
  'size_t',
]);
const OPERATORS = [
  '<<=',
  '>>=',
  '...',
  '->',
  '::',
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
];
const BINARY = {
  '||': 1,
  '&&': 2,
  '|': 3,
  '^': 4,
  '&': 5,
  '==': 6,
  '!=': 6,
  '<': 7,
  '>': 7,
  '<=': 7,
  '>=': 7,
  '<<': 8,
  '>>': 8,
  '+': 9,
  '-': 9,
  '*': 10,
  '/': 10,
  '%': 10,
};

function preprocess(source) {
  const macros = new Map();
  const lines = source
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
    .split('\n')
    .map((line) => {
      const define = line.match(/^\s*#\s*define\s+(\w+)\s+(.+)$/);
      if (define) macros.set(define[1], define[2].trim());
      return /^\s*#/.test(line) ? '' : line;
    });
  return { text: lines.join('\n'), macros };
}

export function lex(source) {
  const { text, macros } = preprocess(source);
  const tokens = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    const number = text
      .slice(i)
      .match(/^(?:0[xX][0-9a-fA-F]+|(?:\d+\.\d*|\.\d+|\d+)(?:[eE][+-]?\d+)?)[fFuUlL]*/);
    if (number && /[\d.]/.test(c) && !(c === '.' && !/\d/.test(text[i + 1]))) {
      const raw = number[0].replace(/[fFuUlL]+$/, '');
      const isFloat = /[.eE]/.test(raw) && !/^0[xX]/.test(raw);
      tokens.push({
        k: 'num',
        v: /^0[xX]/.test(raw) ? parseInt(raw, 16) : Number(raw),
        int: !isFloat && !/[fF]$/.test(number[0]),
      });
      i += number[0].length;
      continue;
    }
    const word = text.slice(i).match(/^[A-Za-z_]\w*/);
    if (word) {
      i += word[0].length;
      if (macros.has(word[0]) && macros.get(word[0]) !== word[0])
        tokens.push(...lex(macros.get(word[0])));
      else tokens.push({ k: 'id', v: word[0] });
      continue;
    }
    if (c === '"' || c === "'") {
      let j = i + 1,
        value = '';
      while (j < text.length && text[j] !== c) {
        if (text[j] === '\\') j++;
        value += text[j++];
      }
      tokens.push({ k: 'str', v: value });
      i = j + 1;
      continue;
    }
    const op = OPERATORS.find((o) => text.startsWith(o, i)) ?? c;
    tokens.push({ k: 'op', v: op });
    i += op.length;
  }
  return tokens;
}

class Parser {
  constructor(tokens) {
    this.t = tokens;
    this.i = 0;
  }
  peek(o = 0) {
    return this.t[this.i + o];
  }
  is(v, o = 0) {
    const t = this.peek(o);
    return !!t && t.k !== 'str' && t.k !== 'num' && t.v === v;
  }
  eat(v) {
    if (!this.is(v)) return false;
    this.i++;
    return true;
  }
  expect(v) {
    if (!this.eat(v)) fail(`syntax:expected '${v}' near '${this.peek()?.v ?? 'end'}'`);
  }
  ident() {
    const t = this.peek();
    if (t?.k !== 'id') fail(`syntax:expected name near '${t?.v ?? 'end'}'`);
    this.i++;
    return t.v;
  }
  // A type is a (qualified) name with optional template arguments and & / *.
  type() {
    while (this.peek()?.k === 'id' && QUALIFIERS.has(this.peek().v)) this.i++;
    let name = this.ident();
    while (this.eat('::')) name += '::' + this.ident();
    if (this.is('<')) {
      let depth = 0;
      do {
        if (this.is('<')) depth++;
        else if (this.is('>')) depth--;
        else if (this.is('>>')) depth -= 2;
        this.i++;
      } while (depth > 0 && this.i < this.t.length);
    }
    while (this.is('[') && this.is(']', 1)) this.i += 2;
    let reference = false;
    while (this.is('&') || this.is('*')) {
      reference ||= this.is('&');
      this.i++;
    }
    return { name, reference };
  }
  looksLikeDeclaration() {
    const start = this.i;
    try {
      const t = this.peek();
      if (t?.k !== 'id' || KEYWORDS.has(t.v)) return false;
      this.type();
      const name = this.peek(),
        after = this.peek(1);
      return (
        name?.k === 'id' &&
        !KEYWORDS.has(name.v) &&
        !!after &&
        after.k === 'op' &&
        ['=', ';', ',', '[', '(', ')'].includes(after.v)
      );
    } catch {
      return false;
    } finally {
      this.i = start;
    }
  }
  program() {
    const functions = new Map(),
      globals = [];
    while (this.i < this.t.length) {
      if (this.eat(';')) continue;
      if (this.is('struct')) fail('syntax:struct');
      const start = this.i;
      const type = this.type();
      const name = this.ident();
      if (this.eat('(')) {
        const params = [];
        while (!this.eat(')')) {
          if (this.is('void') && this.is(')', 1)) {
            this.i++;
            continue;
          }
          const paramType = this.type();
          const paramName = this.peek()?.k === 'id' ? this.ident() : `_${params.length}`;
          while (this.eat('[')) while (!this.eat(']')) this.i++;
          if (this.eat('=')) this.expression(1);
          params.push({ type: paramType.name, name: paramName, reference: paramType.reference });
          this.eat(',');
        }
        if (this.eat(';')) continue;
        const body = this.block();
        const list = functions.get(name) ?? [];
        list.push({ name, type: type.name, params, body });
        functions.set(name, list);
      } else {
        this.i = start;
        globals.push(this.declaration());
      }
    }
    return { functions, globals };
  }
  block() {
    this.expect('{');
    const body = [];
    while (!this.eat('}')) {
      if (this.i >= this.t.length) fail('syntax:unterminated block');
      body.push(this.statement());
    }
    return { s: 'block', body };
  }
  declaration() {
    const type = this.type();
    const items = [];
    do {
      const name = this.ident();
      let size;
      while (this.eat('[')) {
        size = this.is(']') ? null : this.expression();
        this.expect(']');
      }
      let init;
      if (this.eat('=')) init = this.is('{') ? this.initializer() : this.expression(1);
      else if (this.eat('(')) {
        const args = [];
        while (!this.eat(')')) {
          args.push(this.expression(1));
          this.eat(',');
        }
        init = { x: 'call', f: type.name, args };
      }
      items.push({ name, size, init });
    } while (this.eat(','));
    this.expect(';');
    return { s: 'decl', type: type.name, items };
  }
  initializer() {
    this.expect('{');
    const items = [];
    while (!this.eat('}')) {
      items.push(this.is('{') ? this.initializer() : this.expression(1));
      this.eat(',');
    }
    return { x: 'init', items };
  }
  statement() {
    if (this.is('{')) return this.block();
    if (this.eat(';')) return { s: 'block', body: [] };
    if (this.eat('if')) {
      this.expect('(');
      const c = this.expression();
      this.expect(')');
      const a = this.statement();
      const b = this.eat('else') ? this.statement() : null;
      return { s: 'if', c, a, b };
    }
    if (this.eat('for')) {
      this.expect('(');
      const init = this.is(';')
        ? null
        : this.looksLikeDeclaration()
          ? this.declaration()
          : { s: 'expr', e: this.expression() };
      if (!init || init.s === 'expr') this.expect(';');
      const c = this.is(';') ? null : this.expression();
      this.expect(';');
      const step = this.is(')') ? null : this.expression();
      this.expect(')');
      return { s: 'for', init, c, step, body: this.statement() };
    }
    if (this.eat('while')) {
      this.expect('(');
      const c = this.expression();
      this.expect(')');
      return { s: 'for', init: null, c, step: null, body: this.statement() };
    }
    if (this.eat('do')) {
      const body = this.statement();
      this.expect('while');
      this.expect('(');
      const c = this.expression();
      this.expect(')');
      this.expect(';');
      return { s: 'do', body, c };
    }
    if (this.eat('return')) {
      const e = this.is(';') ? null : this.expression();
      this.expect(';');
      return { s: 'return', e };
    }
    if (this.eat('break')) {
      this.expect(';');
      return { s: 'break' };
    }
    if (this.eat('continue')) {
      this.expect(';');
      return { s: 'continue' };
    }
    if (this.eat('switch')) {
      this.expect('(');
      const e = this.expression();
      this.expect(')');
      this.expect('{');
      const cases = [];
      while (!this.eat('}')) {
        if (this.eat('case')) {
          cases.push({ v: this.expression(), body: [] });
          this.expect(':');
        } else if (this.eat('default')) {
          cases.push({ v: null, body: [] });
          this.expect(':');
        } else if (!cases.length) fail('syntax:switch');
        else cases.at(-1).body.push(this.statement());
      }
      return { s: 'switch', e, cases };
    }
    if (this.looksLikeDeclaration()) return this.declaration();
    const e = this.expression();
    this.expect(';');
    return { s: 'expr', e };
  }
  // level 0 allows the comma operator; level 1 is a single assignment expression.
  expression(level = 0) {
    let e = this.assignment();
    if (level === 0) while (this.eat(',')) e = { x: 'comma', a: e, b: this.assignment() };
    return e;
  }
  assignment() {
    const target = this.conditional();
    const op = this.peek();
    if (
      op?.k === 'op' &&
      ['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>='].includes(op.v)
    ) {
      this.i++;
      return { x: 'assign', op: op.v, a: target, b: this.assignment() };
    }
    return target;
  }
  conditional() {
    const c = this.binary(1);
    if (!this.eat('?')) return c;
    const a = this.assignment();
    this.expect(':');
    return { x: 'cond', c, a, b: this.assignment() };
  }
  binary(min) {
    let a = this.unary();
    for (;;) {
      const op = this.peek();
      const precedence = op?.k === 'op' ? BINARY[op.v] : undefined;
      if (!precedence || precedence < min) return a;
      this.i++;
      a = { x: 'bin', op: op.v, a, b: this.binary(precedence + 1) };
    }
  }
  unary() {
    const t = this.peek();
    if (t?.k === 'op' && ['-', '+', '!', '~'].includes(t.v)) {
      this.i++;
      return { x: 'un', op: t.v, a: this.unary() };
    }
    if (t?.k === 'op' && (t.v === '++' || t.v === '--')) {
      this.i++;
      return { x: 'pre', op: t.v, a: this.unary() };
    }
    if (
      this.is('(') &&
      this.peek(1)?.k === 'id' &&
      CAST_TYPES.has(this.peek(1).v) &&
      this.is(')', 2)
    ) {
      const type = this.peek(1).v;
      this.i += 3;
      return { x: 'call', f: type === 'double' ? 'float' : type, args: [this.unary()] };
    }
    return this.postfix(this.primary());
  }
  postfix(e) {
    for (;;) {
      if (this.eat('(')) {
        const args = [];
        while (!this.eat(')')) {
          args.push(this.expression(1));
          this.eat(',');
        }
        e = { x: 'call', f: e.x === 'id' ? e.v : e, args };
      } else if (this.eat('[')) {
        const index = this.expression();
        this.expect(']');
        e = { x: 'idx', a: e, i: index };
      } else if (this.eat('.') || this.eat('->')) e = { x: 'mem', a: e, name: this.ident() };
      else if (this.is('++') || this.is('--')) e = { x: 'post', op: this.t[this.i++].v, a: e };
      else return e;
    }
  }
  primary() {
    const t = this.peek();
    if (!t) fail('syntax:unexpected end');
    this.i++;
    if (t.k === 'num') return { x: 'num', v: t.v, int: t.int };
    if (t.k === 'str') return { x: 'str', v: t.v };
    if (t.k === 'id') {
      if (t.v === 'true' || t.v === 'false') return { x: 'bool', v: t.v === 'true' };
      let name = t.v;
      while (this.is('::')) {
        this.i++;
        name += '::' + this.ident();
      }
      // Template calls such as std::vector<float>() are treated as constructors.
      if (this.is('<') && /^(std::|vector)/.test(name)) {
        let depth = 0;
        do {
          if (this.is('<')) depth++;
          else if (this.is('>')) depth--;
          this.i++;
        } while (depth > 0);
      }
      while (this.is('[') && this.is(']', 1)) {
        this.i += 2;
        name += '[]';
      }
      return { x: 'id', v: name };
    }
    if (t.v === '(') {
      const e = this.expression();
      this.expect(')');
      return e;
    }
    if (t.v === '{') {
      this.i--;
      return this.initializer();
    }
    fail(`syntax:unexpected '${t.v}'`);
  }
}

export function parse(source) {
  return new Parser(lex(source)).program();
}
