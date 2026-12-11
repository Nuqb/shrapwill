// Minimal read-only OpenType/TrueType reader: naming, style and horizontal advances.
// Supports .ttf/.otf and the first face of .ttc collections. Kerning is not applied.

const NAME = { family: 1, subfamily: 2, full: 4, postscript: 6, typoFamily: 16, typoSub: 17 };

function tableDirectory(view, offset) {
  const count = view.getUint16(offset + 4);
  const tables = {};
  for (let i = 0; i < count; i++) {
    const record = offset + 12 + i * 16;
    const tag = String.fromCharCode(...[0, 1, 2, 3].map((n) => view.getUint8(record + n)));
    tables[tag] = { offset: view.getUint32(record + 8), length: view.getUint32(record + 12) };
  }
  return tables;
}

function faceOffsets(view) {
  const tag = view.getUint32(0);
  if (tag !== 0x74746366) return [0]; // 'ttcf'
  const count = view.getUint32(8);
  return Array.from({ length: count }, (_, i) => view.getUint32(12 + i * 4));
}

function utf16(view, start, length) {
  let text = '';
  for (let i = 0; i + 1 < length; i += 2) text += String.fromCharCode(view.getUint16(start + i));
  return text;
}
function latin(view, start, length) {
  let text = '';
  for (let i = 0; i < length; i++) text += String.fromCharCode(view.getUint8(start + i));
  return text;
}

/** Windows English names first, then any Windows name, then Macintosh Roman names. */
function nameRecords(view, table) {
  if (!table) return {};
  const base = table.offset;
  const count = view.getUint16(base + 2);
  const storage = base + view.getUint16(base + 4);
  const ranked = {};
  for (let i = 0; i < count; i++) {
    const at = base + 6 + i * 12;
    const [platform, encoding, language, id, length, offset] = [0, 2, 4, 6, 8, 10].map((n) =>
      view.getUint16(at + n),
    );
    const windows = platform === 3 && (encoding === 1 || encoding === 10 || encoding === 0);
    const rank = windows ? (language === 0x409 ? 3 : 2) : platform === 1 && encoding === 0 ? 1 : 0;
    if (!rank || (ranked[id] && ranked[id].rank >= rank)) continue;
    const text = windows
      ? utf16(view, storage + offset, length)
      : latin(view, storage + offset, length);
    ranked[id] = { rank, text: text.replace(/\0/g, '').trim() };
  }
  return Object.fromEntries(Object.entries(ranked).map(([id, { text }]) => [id, text]));
}

function cmapFormat4(view, at) {
  const segments = view.getUint16(at + 6) / 2;
  const ends = at + 14;
  const starts = ends + segments * 2 + 2;
  const deltas = starts + segments * 2;
  const ranges = deltas + segments * 2;
  return (code) => {
    for (let s = 0; s < segments; s++) {
      if (code > view.getUint16(ends + s * 2)) continue;
      const start = view.getUint16(starts + s * 2);
      if (code < start) return 0;
      const delta = view.getInt16(deltas + s * 2);
      const range = view.getUint16(ranges + s * 2);
      if (!range) return (code + delta) & 0xffff;
      const glyph = view.getUint16(ranges + s * 2 + range + (code - start) * 2);
      return glyph ? (glyph + delta) & 0xffff : 0;
    }
    return 0;
  };
}

function cmapFormat12(view, at) {
  const groups = view.getUint32(at + 12);
  return (code) => {
    for (let g = 0; g < groups; g++) {
      const record = at + 16 + g * 12;
      const start = view.getUint32(record);
      if (code < start) return 0;
      if (code <= view.getUint32(record + 4)) return view.getUint32(record + 8) + code - start;
    }
    return 0;
  };
}

/** Best Unicode mapping: full-repertoire format 12, then BMP format 4, then symbol fonts. */
function characterMap(view, table) {
  if (!table) return () => 0;
  const count = view.getUint16(table.offset + 2);
  const subtables = Array.from({ length: count }, (_, i) => {
    const at = table.offset + 4 + i * 8;
    const offset = table.offset + view.getUint32(at + 4);
    return { platform: view.getUint16(at), encoding: view.getUint16(at + 2), offset };
  }).map((entry) => ({ ...entry, format: view.getUint16(entry.offset) }));
  const pick = (test) => subtables.find(test);
  const full = pick((s) => s.format === 12);
  if (full) return cmapFormat12(view, full.offset);
  const bmp = pick((s) => s.format === 4 && (s.platform === 0 || s.encoding === 1));
  if (bmp) return cmapFormat4(view, bmp.offset);
  const symbol = pick((s) => s.format === 4);
  if (!symbol) return () => 0;
  const map = cmapFormat4(view, symbol.offset);
  return (code) => map(code) || map(0xf000 + code);
}

function advances(view, tables) {
  const metrics = view.getUint16(tables.hhea.offset + 34);
  const base = tables.hmtx?.offset;
  return (glyph) => {
    if (base === undefined || !metrics) return 0;
    return view.getUint16(base + Math.min(glyph, metrics - 1) * 4);
  };
}

function style(view, tables) {
  const os2 = tables['OS/2'];
  const weight = os2 ? view.getUint16(os2.offset + 4) : 400;
  const selection = os2 ? view.getUint16(os2.offset + 62) : 0;
  const macStyle = view.getUint16(tables.head.offset + 44);
  return {
    weight: weight >= 1 && weight <= 1000 ? weight : 400,
    italic: Boolean(selection & 0x201) || Boolean(macStyle & 2),
  };
}

/**
 * Parses a font file's bytes. `family` and `style` follow the typographic names when present,
 * matching how the title renderer's font database groups faces.
 */
export function parseFont(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tables = tableDirectory(view, faceOffsets(view)[0]);
  if (!tables.head || !tables.hhea) throw Error('Not an OpenType font');
  const names = nameRecords(view, tables.name);
  const glyph = characterMap(view, tables.cmap);
  const advance = advances(view, tables);
  const unitsPerEm = view.getUint16(tables.head.offset + 18) || 1000;
  const family = names[NAME.typoFamily] || names[NAME.family];
  if (!family) throw Error('Font has no family name');
  return {
    family,
    style: names[NAME.typoSub] || names[NAME.subfamily] || 'Regular',
    legacyFamily: names[NAME.family] || family,
    legacyStyle: names[NAME.subfamily] || 'Regular',
    fullName: names[NAME.full] || family,
    postscriptName: names[NAME.postscript] || '',
    ...style(view, tables),
    unitsPerEm,
    ascender: view.getInt16(tables.hhea.offset + 4) / unitsPerEm,
    descender: view.getInt16(tables.hhea.offset + 6) / unitsPerEm,
    /** Advance width in em for one character, or undefined when the font lacks it. */
    advance(character) {
      const id = glyph(character.codePointAt(0));
      return id ? advance(id) / unitsPerEm : undefined;
    },
  };
}
