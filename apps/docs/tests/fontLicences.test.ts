import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliDecompressSync } from 'node:zlib';

import { describe, expect, it } from 'vitest';

/** The font files the docs site serves, with the licence of each font beside them. */
const FONTS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'fonts');

/** The tags a WOFF2 table directory names by their index (WOFF File Format 2.0, 5.1). */
// prettier-ignore
const KNOWN_TAGS = [
  'cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca', 'prep', 'CFF ',
  'VORG', 'EBDT', 'EBLC', 'gasp', 'hdmx', 'kern', 'LTSH', 'PCLT', 'VDMX', 'vhea', 'vmtx', 'BASE', 'GDEF', 'GPOS',
  'GSUB', 'EBSC', 'JSTF', 'MATH', 'CBDT', 'CBLC', 'COLR', 'CPAL', 'SVG ', 'sbix', 'acnt', 'avar', 'bdat', 'bloc',
  'bsln', 'cvar', 'fdsc', 'feat', 'fmtx', 'fvar', 'gvar', 'hsty', 'just', 'lcar', 'mort', 'morx', 'opbd', 'prop',
  'trak', 'Zapf', 'Silf', 'Glat', 'Gloc', 'Feat', 'Sill',
];

/** The tables of a WOFF2 font: its table directory, then one Brotli stream of every table in the order it names. */
function woff2Tables(file: string): Map<string, Buffer> {
  const font = readFileSync(file);
  expect(font.toString('latin1', 0, 4), file).toBe('wOF2');
  const count = font.readUInt16BE(12);
  const compressed = font.readUInt32BE(20);
  let at = 48;
  const base128 = () => {
    let value = 0;
    for (let i = 0; i < 5; i++) {
      const byte = font[at++];
      value = value * 128 + (byte & 127);
      if (!(byte & 128)) return value;
    }
    throw new Error(`${file}: a length of more than five bytes`);
  };
  const directory: { tag: string; length: number }[] = [];
  for (let i = 0; i < count; i++) {
    const flags = font[at++];
    let tag = KNOWN_TAGS[flags & 63];
    if ((flags & 63) === 63) {
      tag = font.toString('latin1', at, at + 4);
      at += 4;
    }
    const original = base128();
    // glyf and loca are transformed at version 0, hmtx at version 1: the stream holds their transformed length
    const transformed = (['glyf', 'loca'].includes(tag) && flags >> 6 === 0) || (tag === 'hmtx' && flags >> 6 === 1);
    directory.push({ tag, length: transformed ? base128() : original });
  }
  const data = brotliDecompressSync(font.subarray(at, at + compressed));
  const tables = new Map<string, Buffer>();
  let offset = 0;
  for (const { tag, length } of directory) {
    tables.set(tag, data.subarray(offset, offset + length));
    offset += length;
  }
  return tables;
}

/** The copyright a font states (name 0 of its name table). */
function copyrightOf(file: string): string | null {
  const name = woff2Tables(file).get('name')!;
  const strings = name.readUInt16BE(4);
  for (let i = 0; i < name.readUInt16BE(2); i++) {
    const record = 6 + i * 12;
    if (name.readUInt16BE(record + 6) !== 0) continue;
    const start = strings + name.readUInt16BE(record + 10);
    const raw = Buffer.from(name.subarray(start, start + name.readUInt16BE(record + 8)));
    // The strings of the Unicode and Windows platforms are UTF-16BE; a Macintosh one is a byte per letter
    return name.readUInt16BE(record) === 1 ? raw.toString('latin1') : raw.swap16().toString('utf16le');
  }
  return null;
}

/** The authors a copyright names: `The JetBrains Mono Project Authors`. */
const authorsOf = (copyright: string) => /^Copyright \d{4}(?:-\d{4})? (The .+? Project Authors)\b/.exec(copyright)?.[1];

/** What the whole text of the SIL Open Font License 1.1 holds, past its first notice. */
const OFL_PARTS = [
  'SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007',
  'PREAMBLE',
  'DEFINITIONS',
  'PERMISSION & CONDITIONS',
  'TERMINATION',
  'DISCLAIMER',
];

// The licence of JetBrains Mono beside its files was a pointer to the OFL instead of its text: the OFL asks every copy
// of a font for its copyright and the license
describe('the licences of the fonts of the docs site', () => {
  const licences = readdirSync(FONTS)
    .filter((file) => /^OFL-.+\.txt$/.test(file))
    .map((file) => ({ file, text: readFileSync(path.join(FONTS, file), 'utf8') }));

  it('stand beside every font, under the copyright the font states', () => {
    const fonts = readdirSync(FONTS).filter((file) => file.endsWith('.woff2'));
    expect(fonts.length).toBeGreaterThan(0);
    for (const font of fonts) {
      const authors = authorsOf(copyrightOf(path.join(FONTS, font)) ?? '');
      expect(authors, font).toBeDefined();
      const licence = licences.find(({ text }) => authorsOf(text.split('\n')[0]) === authors);
      expect(licence?.file, `${font}: the licence of ${authors}`).toBeDefined();
    }
  });

  it('hold the whole text of the OFL', () => {
    for (const { file, text } of licences) {
      for (const part of OFL_PARTS) expect(text, `${file}: ${part}`).toContain(part);
    }
  });
});
