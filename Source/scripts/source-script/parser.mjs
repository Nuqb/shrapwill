// Recursive-descent parser for the effect host script subset. Produces a plain AST:
// {functions: Map<name, definition[]>, globals: statement[]}.
import { lex, ScriptError } from './lexer.mjs';

const qualifiers = new Set(['const', 'in', 'out', 'inout', 'uniform', 'highp', 'mediump', 'lowp']);
const binaryLevels = [
  ['||'],
  ['&&'],
  ['|'],
  ['^'],
  ['&'],
  ['==', '!='],
  ['<', '>', '<=', '>='],
  ['<<', '>>'],
  ['+', '-'],
  ['*', '/', '%'],
];
const assignments = new Set(['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=']);
const statementKeywords = new Set([
  'if',
  'for',
  'while',
  'do',
  'return',
  'break',
  'continue',
  'else',
  'switch',
]);

class Parser {
  constructor(tokens) {
    this.tokens = tokens;
    this.at = 0;
  }
  peek(offset = 0) {
    return this.tokens[Math.min(this.at + offset, this.tokens.length - 1)];
  }
  next() {
    return this.tokens[this.at++];
  }
  is(value, offset = 0) {
    const token = this.peek(offset);
    return token.type !== 'string' && token.value === value;
  }
  accept(value) {
    if (!this.is(value)) return false;
    this.at++;
    return true;
  }
  expect(value) {
    if (!this.accept(value))
      throw new ScriptError(`syntax: expected ${value} near line ${this.peek().line}`);
  }
  name() {
    const token = this.next();
    if (token.type !== 'name')
      throw new ScriptError(`syntax: expected name near line ${token.line}`);
    return token.value;
  }

  // A declaration starts with [qualifiers] Type [&|@] ['[]'] name.
  declarationLength() {
    let offset = 0;
    while (this.peek(offset).type === 'name' && qualifiers.has(this.peek(offset).value)) offset++;
    const type = this.peek(offset);
    if (type.type !== 'name' || statementKeywords.has(type.value) || type.value === 'return')
      return 0;
    offset++;
    while (this.is('&', offset) || this.is('@', offset)) offset++;
    if (this.is('[', offset) && this.is(']', offset + 1)) offset += 2;
    while (this.peek(offset).type === 'name' && qualifiers.has(this.peek(offset).value)) offset++;
    return this.peek(offset).type === 'name' ? offset : 0;
  }
  type() {
    const qualifier = [];
    while (this.peek().type === 'name' && qualifiers.has(this.peek().value))
      qualifier.push(this.next().value);
    const name = this.name();
    let array = false;
    while (this.accept('&') || this.accept('@'));
    if (this.is('[') && this.is(']', 1)) {
      this.at += 2;
      array = true;
    }
    while (this.peek().type === 'name' && qualifiers.has(this.peek().value))
      qualifier.push(this.next().value);
    return { name, array, out: qualifier.includes('out') || qualifier.includes('inout') };
  }

  program() {
    const functions = new Map();
    const globals = [];
    while (this.peek().type !== 'eof') {
      if (this.accept(';')) continue;
      const length = this.declarationLength();
      if (length && this.is('(', length + 1)) {
        const definition = this.functionDefinition();
        if (!definition) continue;
        if (!functions.has(definition.name)) functions.set(definition.name, []);
        functions.get(definition.name).push(definition);
      } else if (length) globals.push(this.declaration());
      else
        throw new ScriptError(
          `syntax: unexpected ${this.peek().value} near line ${this.peek().line}`,
        );
    }
    return { functions, globals };
  }
  functionDefinition() {
    const ret = this.type();
    const name = this.name();
    this.expect('(');
    const params = [];
    if (!this.is(')'))
      do {
        if (this.is('void') && this.is(')', 1)) {
          this.next();
          break;
        }
        const type = this.type();
        const param = {
          type,
          name: this.peek().type === 'name' ? this.name() : `_${params.length}`,
        };
        while (this.accept('[')) {
          if (!this.is(']')) this.expression();
          this.expect(']');
          param.type = { ...param.type, array: true };
        }
        if (this.accept('=')) param.init = this.assignment();
        params.push(param);
      } while (this.accept(','));
    this.expect(')');
    if (this.accept(';')) return undefined;
    return { ret, name, params, body: this.block() };
  }
  block() {
    this.expect('{');
    const body = [];
    while (!this.accept('}')) {
      if (this.peek().type === 'eof') throw new ScriptError('syntax: unterminated block');
      body.push(this.statement());
    }
    return { k: 'block', body };
  }
  declaration() {
    const type = this.type();
    const items = [];
    do {
      const item = { name: this.name() };
      item.sizes = [];
      while (this.accept('[')) {
        item.sizes.push(this.is(']') ? undefined : this.expression());
        this.expect(']');
        item.array = true;
      }
      if (this.accept('=')) item.init = this.is('{') ? this.initializerList() : this.assignment();
      else if (this.is('('))
        item.init = { k: 'call', callee: type.name, args: this.argumentList() };
      items.push(item);
    } while (this.accept(','));
    this.expect(';');
    return { k: 'decl', type, items };
  }
  initializerList() {
    this.expect('{');
    const items = [];
    while (!this.accept('}')) {
      items.push(this.is('{') ? this.initializerList() : this.assignment());
      this.accept(',');
    }
    return { k: 'list', items };
  }
  statement() {
    const token = this.peek();
    if (this.is('{')) return this.block();
    if (this.accept(';')) return { k: 'empty' };
    if (token.type === 'name') {
      const handler = this[`statement_${token.value}`];
      if (handler && statementKeywords.has(token.value)) {
        this.next();
        return handler.call(this);
      }
      if (this.declarationLength()) return this.declaration();
    }
    const e = this.expression();
    this.expect(';');
    return { k: 'expr', e };
  }
  statement_if() {
    this.expect('(');
    const c = this.expression();
    this.expect(')');
    const t = this.statement();
    const f = this.accept('else') ? this.statement() : undefined;
    return { k: 'if', c, t, f };
  }
  statement_for() {
    this.expect('(');
    let init;
    if (this.accept(';')) init = { k: 'empty' };
    else if (this.declarationLength()) init = this.declaration();
    else {
      init = { k: 'expr', e: this.expression() };
      this.expect(';');
    }
    const c = this.is(';') ? undefined : this.expression();
    this.expect(';');
    const step = this.is(')') ? undefined : this.expression();
    this.expect(')');
    return { k: 'for', init, c, step, body: this.statement() };
  }
  statement_while() {
    this.expect('(');
    const c = this.expression();
    this.expect(')');
    return { k: 'for', init: { k: 'empty' }, c, body: this.statement() };
  }
  statement_do() {
    const body = this.statement();
    this.expect('while');
    this.expect('(');
    const c = this.expression();
    this.expect(')');
    this.expect(';');
    return { k: 'do', body, c };
  }
  statement_return() {
    const e = this.is(';') ? undefined : this.expression();
    this.expect(';');
    return { k: 'return', e };
  }
  statement_break() {
    this.expect(';');
    return { k: 'break' };
  }
  statement_continue() {
    this.expect(';');
    return { k: 'continue' };
  }
  statement_switch() {
    throw new ScriptError('syntax: switch');
  }

  expression() {
    const first = this.assignment();
    if (!this.is(',')) return first;
    const items = [first];
    while (this.accept(',')) items.push(this.assignment());
    return { k: 'sequence', items };
  }
  assignment() {
    const target = this.conditional();
    const op = this.peek().value;
    if (this.peek().type === 'punct' && assignments.has(op)) {
      this.next();
      return { k: 'assign', op, target, value: this.assignment() };
    }
    return target;
  }
  conditional() {
    const c = this.binary(0);
    if (!this.accept('?')) return c;
    const a = this.assignment();
    this.expect(':');
    return { k: 'cond', c, a, b: this.assignment() };
  }
  binary(level) {
    if (level === binaryLevels.length) return this.unary();
    let left = this.binary(level + 1);
    while (this.peek().type === 'punct' && binaryLevels[level].includes(this.peek().value)) {
      const op = this.next().value;
      left = { k: 'binary', op, a: left, b: this.binary(level + 1) };
    }
    return left;
  }
  unary() {
    const token = this.peek();
    if (token.type === 'punct' && ['-', '+', '!', '~', '++', '--'].includes(token.value)) {
      this.next();
      return { k: 'unary', op: token.value, e: this.unary() };
    }
    return this.postfix(this.primary());
  }
  argumentList() {
    this.expect('(');
    const args = [];
    if (!this.accept(')')) {
      do args.push(this.assignment());
      while (this.accept(','));
      this.expect(')');
    }
    return args;
  }
  postfix(e) {
    for (;;) {
      if (this.is('('))
        e = { k: 'call', callee: e.k === 'name' ? e.v : e, args: this.argumentList() };
      else if (this.accept('[')) {
        e = { k: 'index', o: e, i: this.expression() };
        this.expect(']');
      } else if (this.accept('.') || this.accept('->'))
        e = { k: 'member', o: e, name: this.name() };
      else if (this.is('++') || this.is('--')) e = { k: 'postfix', op: this.next().value, e };
      else return e;
    }
  }
  primary() {
    const token = this.next();
    if (token.type === 'number') return numberLiteral(token.value);
    if (token.type === 'string') return { k: 'str', v: token.value };
    if (token.type === 'name') {
      if (token.value === 'true' || token.value === 'false')
        return { k: 'bool', v: token.value === 'true' };
      if (
        this.is('[') &&
        (this.is(']', 1) || this.is(']', 2)) &&
        this.is('(', this.is(']', 1) ? 2 : 3)
      ) {
        this.at += this.is(']', 1) ? 2 : 3;
        return { k: 'name', v: token.value + '[]' };
      }
      if (this.is('::')) {
        this.next();
        return { k: 'name', v: this.name() };
      }
      return { k: 'name', v: token.value };
    }
    if (token.value === '(') {
      const e = this.expression();
      this.expect(')');
      return e;
    }
    if (token.value === '{') {
      this.at--;
      return this.initializerList();
    }
    throw new ScriptError(
      `syntax: unexpected ${token.value || token.type} near line ${token.line}`,
    );
  }
}

function numberLiteral(text) {
  if (/^0[xX]/.test(text))
    return { k: 'num', v: Number(text.replace(/[uUlL]+$/, '')), float: false };
  const plain = text.replace(/[fFuUlL]+$/, '');
  const float = /[.eE]/.test(plain);
  return { k: 'num', v: Number(plain), float: float || /[fF]$/.test(text) };
}

/** Parses a decoded script into functions and global declarations. */
export function parseScript(source) {
  return new Parser(lex(source)).program();
}
