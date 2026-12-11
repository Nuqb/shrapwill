// A small markdown reader for agent replies: paragraphs, headings, lists, code blocks,
// bold, italic and inline code. It returns plain data, so nothing is injected as HTML.

export type Inline = { kind: 'text' | 'bold' | 'italic' | 'code'; text: string };
export type Block =
  | { kind: 'paragraph'; lines: Inline[][] }
  | { kind: 'heading'; text: Inline[] }
  | { kind: 'list'; ordered: boolean; items: Inline[][] }
  | { kind: 'code'; text: string };

const inlinePattern = /(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/g;

/** Splits one line into plain, bold, italic and code runs. */
export function parseInline(line: string): Inline[] {
  const runs: Inline[] = [];
  let last = 0;
  for (const match of line.matchAll(inlinePattern)) {
    const token = match[0];
    const at = match.index ?? 0;
    if (at > last) runs.push({ kind: 'text', text: line.slice(last, at) });
    if (token.startsWith('`')) runs.push({ kind: 'code', text: token.slice(1, -1) });
    else if (token.startsWith('**') || token.startsWith('__'))
      runs.push({ kind: 'bold', text: token.slice(2, -2) });
    else runs.push({ kind: 'italic', text: token.slice(1, -1) });
    last = at + token.length;
  }
  if (last < line.length) runs.push({ kind: 'text', text: line.slice(last) });
  return runs;
}

const bullet = /^\s*[-*•]\s+/;
const numbered = /^\s*\d+[.)]\s+/;
const heading = /^#{1,6}\s+/;

/** Reads the lines of a list that starts at `start`. */
function readList(lines: string[], start: number) {
  const ordered = numbered.test(lines[start]);
  const marker = ordered ? numbered : bullet;
  const items: Inline[][] = [];
  let index = start;
  while (index < lines.length && marker.test(lines[index]))
    items.push(parseInline(lines[index++].replace(marker, '')));
  return { block: { kind: 'list', ordered, items } as Block, next: index };
}

/** Reads a fenced code block; an unfinished fence (still streaming) runs to the end. */
function readCode(lines: string[], start: number) {
  let index = start + 1;
  const body: string[] = [];
  while (index < lines.length && !lines[index].trim().startsWith('```')) body.push(lines[index++]);
  return { block: { kind: 'code', text: body.join('\n') } as Block, next: index + 1 };
}

function readParagraph(lines: string[], start: number) {
  const body: Inline[][] = [];
  let index = start;
  const ends = (line: string) =>
    !line.trim() || bullet.test(line) || numbered.test(line) || heading.test(line);
  while (index < lines.length && !(index > start && ends(lines[index])) && lines[index].trim())
    body.push(parseInline(lines[index++]));
  return { block: { kind: 'paragraph', lines: body } as Block, next: Math.max(index, start + 1) };
}

/** Reads the block that starts at a non-blank line. */
function readBlock(lines: string[], index: number) {
  const line = lines[index];
  if (line.trim().startsWith('```')) return readCode(lines, index);
  if (heading.test(line)) {
    const block: Block = { kind: 'heading', text: parseInline(line.replace(heading, '')) };
    return { block, next: index + 1 };
  }
  if (bullet.test(line) || numbered.test(line)) return readList(lines, index);
  return readParagraph(lines, index);
}

/** Splits a reply into blocks. */
export function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const blocks: Block[] = [];
  let index = 0;
  while (index < lines.length) {
    if (!lines[index].trim()) {
      index++;
      continue;
    }
    const read = readBlock(lines, index);
    blocks.push(read.block);
    index = read.next;
  }
  return blocks;
}
