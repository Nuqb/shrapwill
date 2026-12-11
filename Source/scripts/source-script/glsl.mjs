// GLSL ES 3.00 emission of expression IR for `#define param_<name> <expr>` stage values.
// Shared subexpressions of large values move into a small helper function per parameter.
import { sizeOf } from './ir.mjs';
import { unsupported } from './values.mjs';

const unsupportedSize = () => unsupported('unsupported-script:parameter-expression-size');

const keySplineSource = `float shr_ksA(float a1,float a2){return 1.0-3.0*a2+3.0*a1;}
float shr_ksB(float a1,float a2){return 3.0*a2-6.0*a1;}
float shr_ksBezier(float t,float a1,float a2){return((shr_ksA(a1,a2)*t+shr_ksB(a1,a2))*t+3.0*a1)*t;}
float shr_ksSlope(float t,float a1,float a2){return 3.0*shr_ksA(a1,a2)*t*t+2.0*shr_ksB(a1,a2)*t+3.0*a1;}
float shr_KeySpline(vec4 p,float x){
if(p.x==p.y&&p.z==p.w)return x;
float t=x;
for(int i=0;i<6;++i){float s=shr_ksSlope(t,p.x,p.z);if(s==0.0)break;t-=(shr_ksBezier(t,p.x,p.z)-x)/s;}
return shr_ksBezier(t,p.y,p.w);}
`;

export function floatLiteral(value) {
  if (!Number.isFinite(value)) return value > 0 ? '1e30' : value < 0 ? '-1e30' : '0.0';
  let text = String(Math.fround(value) === value ? value : Number(value.toPrecision(9)));
  if (!/[.e]/.test(text)) text += '.0';
  else if (/e/.test(text) && !/\./.test(text)) text = text.replace('e', '.0e');
  return text;
}

function literal(type, value) {
  const values = Array.isArray(value) ? value : [value];
  const scalar = (item) => {
    if (type === 'bool' || type.startsWith('bvec')) return item ? 'true' : 'false';
    if (type === 'int' || type.startsWith('ivec')) return String(Math.trunc(item));
    return floatLiteral(item);
  };
  if (sizeOf(type) === 1) {
    const text = scalar(values[0]);
    return text.startsWith('-') ? `(${text})` : text;
  }
  if (values.every((item) => item === values[0])) return `${type}(${scalar(values[0])})`;
  return `${type}(${values.map(scalar).join(',')})`;
}

// Structural keys use interned ids of children, so shared subtrees stay linear in size.
const interned = new Map();
function nodeKey(node, keys) {
  if (keys.has(node)) return keys.get(node);
  const parts = [
    node.op,
    node.type,
    node.o,
    node.fn,
    node.name,
    JSON.stringify(node.value),
    node.comps?.join(''),
  ];
  for (const child of children(node)) parts.push(nodeKey(child, keys));
  const text = parts.join('|');
  if (!interned.has(text)) interned.set(text, `#${interned.size}`);
  const key = interned.get(text);
  keys.set(node, key);
  return key;
}
const children = (node) => [node.a, node.b, node.c, ...(node.args ?? [])].filter(Boolean);

class Emitter {
  constructor() {
    this.keys = new Map();
    this.counts = new Map();
    this.temps = new Map();
    this.statements = [];
    this.usesKeySpline = false;
  }
  count(node) {
    const key = nodeKey(node, this.keys);
    const seen = this.counts.get(key) ?? 0;
    this.counts.set(key, seen + 1);
    if (!seen) for (const child of children(node)) this.count(child);
  }
  text(node) {
    const key = nodeKey(node, this.keys);
    if (this.temps.has(key)) return this.temps.get(key);
    const text = this.expression(node);
    const shared = this.counts.get(key) > 1 && !['const', 'uniform'].includes(node.op);
    if (!shared || this.inline) return text;
    const name = `t${this.temps.size}`;
    this.statements.push(`${node.type} ${name}=${text};`);
    this.temps.set(key, name);
    return name;
  }
  expression(node) {
    const t = (child) => this.text(child);
    switch (node.op) {
      case 'const':
        return literal(node.type, node.value);
      case 'uniform':
        return node.name;
      case 'bin':
        return `(${t(node.a)}${node.o}${t(node.b)})`;
      case 'un':
        return `(${node.o}${t(node.a)})`;
      case 'sel':
        return `(${t(node.c)}?${t(node.a)}:${t(node.b)})`;
      case 'swz':
        return `${t(node.a)}.${node.comps.map((index) => 'xyzw'[index]).join('')}`;
      case 'ctor':
        return `${node.type}(${node.args.map(t).join(',')})`;
      case 'call':
        if (node.fn === 'KeySpline') this.usesKeySpline = true;
        return `${node.fn === 'KeySpline' ? 'shr_KeySpline' : node.fn}(${node.args.map(t).join(',')})`;
      default:
        throw Error(`Unknown IR node ${node.op}`);
    }
  }
}

/**
 * Emits `#define param_<name> ...` lines for a stage. Small values are inlined; larger
 * ones become `shr_param_<name>()` helpers with shared subexpressions in locals.
 */
export function emitDefines(values) {
  const defines = [];
  const helpers = [];
  let usesKeySpline = false;
  for (const [name, node] of values) {
    const shared = new Emitter();
    shared.count(node);
    const result = shared.text(node);
    usesKeySpline ||= shared.usesKeySpline;
    if (!shared.statements.length && result.length <= 600) {
      defines.push(`#define param_${name} ${result}`);
      continue;
    }
    if (shared.statements.reduce((sum, line) => sum + line.length, 0) > 200000)
      throw unsupportedSize();
    helpers.push(
      `${node.type} shr_param_${name}(){\n${shared.statements.join('\n')}\nreturn ${result};}`,
    );
    defines.push(`#define param_${name} shr_param_${name}()`);
  }
  const prelude = usesKeySpline ? keySplineSource : '';
  return { defines: defines.join('\n'), helpers: prelude + helpers.join('\n') };
}

/** GLSL text of a single value (used for select stages and diagnostics). */
export function emitExpression(node) {
  const emitter = new Emitter();
  emitter.count(node);
  emitter.inline = true;
  return {
    text: emitter.text(node),
    usesKeySpline: emitter.usesKeySpline,
    keySpline: keySplineSource,
  };
}
