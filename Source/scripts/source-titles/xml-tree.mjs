// A small XML element reader for the title design files. It handles elements, attributes and
// the five predefined entities; text content, comments and DTDs are ignored.

const entities = { quot: '"', apos: "'", lt: '<', gt: '>', amp: '&' };
export const unescapeXml = (text) =>
  String(text).replace(/&(quot|apos|lt|gt|amp|#\d+|#x[0-9a-f]+);/gi, (_, name) => {
    if (name[0] !== '#') return entities[name.toLowerCase()];
    const code =
      name[1].toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return String.fromCodePoint(code);
  });

function attributes(source) {
  const result = {};
  for (const match of source.matchAll(/([\w.:-]+)\s*=\s*"([^"]*)"/g))
    result[match[1]] = unescapeXml(match[2]);
  return result;
}

/** Parses XML text into {name, attributes, children} elements under a synthetic root. */
export function parseXml(text) {
  const root = { name: '#root', attributes: {}, children: [] };
  const stack = [root];
  for (const match of String(text).matchAll(/<(\/?)([\w.:-]+)((?:[^>"]|"[^"]*")*?)(\/?)>/g)) {
    const [, closing, name, rest, selfClosing] = match;
    if (closing) {
      if (stack.length > 1 && stack.at(-1).name === name) stack.pop();
      continue;
    }
    const element = { name, attributes: attributes(rest), children: [] };
    stack.at(-1).children.push(element);
    if (!selfClosing) stack.push(element);
  }
  return root;
}

export const children = (element, name) =>
  (element?.children ?? []).filter((child) => child.name === name);
export const child = (element, name) => children(element, name)[0];

/** First descendant (depth-first) with this name. */
export function find(element, name) {
  for (const item of element?.children ?? []) {
    if (item.name === name) return item;
    const nested = find(item, name);
    if (nested) return nested;
  }
  return undefined;
}

export function findAll(element, name, out = []) {
  for (const item of element?.children ?? []) {
    if (item.name === name) out.push(item);
    findAll(item, name, out);
  }
  return out;
}
