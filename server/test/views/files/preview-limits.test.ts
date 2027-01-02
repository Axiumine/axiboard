// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Small documents that say they hold a great deal: what is read of a presentation and of a PDF page has a limit, each
// part is read once, and what is left out is said.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readDeck } from '../../../src/views/files/preview/deck';
import { readPdf } from '../../../src/views/files/preview/pdf';
import { openZip } from '../../../src/views/files/preview/zip';
import { pdfObject, pdfOf, zip } from '../../support/documents';

const MB = 1024 * 1024;
const zeros = (megabytes: number): Buffer => Buffer.alloc(megabytes * MB);

test('a zip unpacks each file once, and leaves out one over its size or over the room for all', () => {
  const read = openZip(zip({ a: zeros(30), b: zeros(30), c: zeros(30), d: 'hi' }));
  const first = read('a');
  assert.equal(first?.length, 30 * MB);
  assert.equal(read('a'), first);
  assert.equal(read('a', MB), null);
  assert.equal(read('b')?.length, 30 * MB);
  assert.equal(read('c'), null);
  assert.equal(read('c'), null);
  assert.equal(read('d')?.toString(), 'hi');
});

test('a stored file over its size is left out, and nothing is unpacked once the room is gone', () => {
  assert.equal(openZip(zip({ a: 'hi' }, 0))('a', 1), null);
  const full = openZip(zip({ a: zeros(32), b: zeros(32), c: 'hi' }));
  assert.ok(full('a'));
  assert.ok(full('b'));
  assert.equal(full('c'), null);
});

test('a file that does not unpack is an error, not one left out', () => {
  const broken = zip({ 'a.txt': 'hi' }, 0);
  broken.writeUInt16LE(8, broken.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])) + 10);
  assert.throws(() => openZip(broken)('a.txt'), /invalid|unexpected/);
});

type Related = readonly [string, string, string];
const relationship = ([id, type, target]: Related): string => `<Relationship Id="${id}" Type="http://x/${type}" Target="${target}"/>`;
const relationships = (list: readonly Related[]): string => `<Relationships>${list.map(relationship).join('')}</Relationships>`;
const HUGE = `<p:sld>${' '.repeat(4 * MB)}</p:sld>`;

/** A presentation whose slides are the parts named, in that order. */
function presentation(order: readonly string[], parts: Readonly<Record<string, string | Buffer>>): Buffer {
  const names = [...new Set(order)];
  return zip({
    'ppt/presentation.xml': order.map((name) => `<p:sldId r:id="${name}"/>`).join(''),
    'ppt/_rels/presentation.xml.rels': relationships(names.map((name) => [name, 'slide', `slides/${name}.xml`])),
    ...parts,
  });
}

const blips = (id: string, count: number): string => `<a:blip r:embed="${id}"/>`.repeat(count);

test('a slide referred to a great many times is read once, and only so many slides are given', () => {
  const deck = readDeck(
    presentation(
      Array.from({ length: 600 }, () => 'one'),
      { 'ppt/slides/one.xml': '<p:sld/>' },
    ),
  );
  assert.equal(deck.slides.length, 500);
  assert.equal(deck.slides[499], deck.slides[0]);
  assert.equal(deck.more, 'Only the first 500 of 600 slides are shown.');
});

test('a slide shows so many pictures, each read once, and says how many it leaves out', () => {
  const deck = readDeck(
    presentation(['one', 'two'], {
      'ppt/slides/one.xml': `<p:sld>${blips('p', 20)}</p:sld>`,
      'ppt/slides/_rels/one.xml.rels': relationships([['p', 'image', '../media/a.png']]),
      'ppt/slides/two.xml': `<p:sld>${blips('big', 1)}</p:sld>`,
      'ppt/slides/_rels/two.xml.rels': relationships([['big', 'image', '../media/big.png']]),
      'ppt/media/a.png': 'picture',
      'ppt/media/big.png': zeros(9),
    }),
  );
  const [one, two] = deck.slides;
  assert.equal(one?.pictures.length, 12);
  assert.deepEqual(one.leftOut, ['Pictures of this slide that are not shown: 8.']);
  assert.deepEqual([two?.pictures, two?.leftOut], [[], ['Pictures of this slide that are not shown: 1.']]);
  assert.equal(deck.more, null);
});

test('a part that unpacks to too much is left out with a word, and the notes two slides share are read once', () => {
  const notes: Related = ['n', 'notesSlide', '../notesSlides/n.xml'];
  const deck = readDeck(
    presentation(['huge', 'tied', 'one', 'two'], {
      'ppt/slides/huge.xml': HUGE,
      'ppt/slides/tied.xml': '<p:sld/>',
      'ppt/slides/_rels/tied.xml.rels': HUGE,
      'ppt/slides/one.xml': '<p:sld/>',
      'ppt/slides/_rels/one.xml.rels': relationships([notes]),
      'ppt/slides/two.xml': '<p:sld/>',
      'ppt/slides/_rels/two.xml.rels': relationships([notes]),
      'ppt/notesSlides/n.xml': HUGE,
    }),
  );
  assert.deepEqual(
    deck.slides.map((slide) => slide.leftOut),
    [['This slide is not shown: it unpacks to too much.'], ['Its pictures and notes are not shown: they unpack to too much.'], ['Its notes are not shown: they unpack to too much.'], ['Its notes are not shown: they unpack to too much.']],
  );
  for (const part of ['ppt/presentation.xml', 'ppt/_rels/presentation.xml.rels']) {
    assert.throws(() => readDeck(zip({ [part]: HUGE })), /unpacks to too much/);
  }
});

const CATALOG = pdfObject(1, '<< /Type /Catalog /Pages 2 0 R >>') + pdfObject(2, '<< /Type /Pages /Kids [3 0 R] >>');
const page = (contents: string, resources = ''): string => pdfObject(3, `<< /Type /Page /Contents ${contents} ${resources}>>`);
const readFirst = (...objects: readonly string[]) => readPdf(pdfOf(CATALOG, ...objects)).read(0);
/** A content of about so many megabytes, most of it a comment. */
const padded = (content: string, megabytes: number): string => `${content}\n%${'x'.repeat(megabytes * MB)}\n`;
const NOTHING_CUT = { text: 'hi', cut: false };

test('a page whose contents name one large stream many times is read as far as the limit', () => {
  const large = pdfObject(4, '', padded('BT (hi) Tj ET', 1), true);
  assert.deepEqual(readFirst(page('[4 0 R 4 0 R]'), large), { text: 'hihi', cut: false });
  const many = readFirst(page(`[${'4 0 R '.repeat(40)}]`), large);
  assert.equal(many.cut, true);
  assert.match(many.text, /^(hi)+$/);
  assert.ok(many.text.length < 40);
});

test('a form drawn many times counts each time against the limit', () => {
  const form = pdfObject(5, '/Subtype /Form', padded('BT (hi) Tj ET', 1), true);
  const drawn = (times: number) => readFirst(page('4 0 R', '/Resources << /XObject << /X 5 0 R >> >>'), pdfObject(4, '', '/X Do '.repeat(times)), form);
  assert.equal(drawn(1).cut, false);
  assert.equal(drawn(100).cut, true);
});

test('a stream that unpacks to too much, or to more than there is room for, is left out', () => {
  const over = pdfObject(4, '', padded('BT (hi) Tj ET', 33), true);
  assert.deepEqual(readFirst(page('4 0 R'), over), { text: '', cut: true });
  const full = pdfObject(4, '', 'x'.repeat(32 * MB), true);
  const after = [pdfObject(5, '', 'BT (no) Tj ET', true), pdfObject(6, '', 'BT (no) Tj ET')];
  assert.deepEqual(readFirst(page('[4 0 R 5 0 R 6 0 R]'), full, ...after), { text: '', cut: true });
  assert.deepEqual(readFirst(page('4 0 R'), pdfObject(4, '', 'BT (hi) Tj ET', true)), NOTHING_CUT);
});

test('objects packed in too large a stream are left out, and every page says that not all is there', () => {
  const packed = (id: number, megabytes: number): string => pdfObject(id, '/Type /ObjStm /N 0 /First 0', 'x'.repeat(megabytes * MB), true);
  const content = pdfObject(4, '', 'BT (hi) Tj ET');
  assert.deepEqual(readFirst(page('4 0 R'), content, packed(7, 33)), { text: 'hi', cut: true });
  assert.deepEqual(readFirst(page('4 0 R'), content, packed(7, 32), packed(8, 32), packed(9, 1)), { text: 'hi', cut: true });
  assert.deepEqual(readFirst(page('4 0 R'), content, packed(7, 1)), NOTHING_CUT);
});

test('a page writes so many characters and no more, however its font spells them', () => {
  const long = readFirst(page('4 0 R'), pdfObject(4, '', `BT (${'a'.repeat(MB + 10)}) Tj (more) Tj ET`, true));
  assert.deepEqual([long.text.length, long.cut], [MB, true]);
  const glyph = `/CIDInit begin 1 beginbfchar <41> <${'0042'.repeat(100)}> endbfchar endcmap`;
  const fonts = '/Resources << /Font << /F 5 0 R >> >>';
  const font = [pdfObject(5, '<< /Type /Font /Subtype /Type1 /ToUnicode 6 0 R >>'), pdfObject(6, '', glyph, true)];
  const show = (times: number) => readFirst(page('4 0 R', fonts), pdfObject(4, '', `BT /F 1 Tf (${'A'.repeat(times)}) Tj ET`, true), ...font);
  assert.deepEqual(show(1), { text: 'B'.repeat(32), cut: false });
  const much = show(MB / 16);
  assert.deepEqual([much.text.length, much.cut], [MB, true]);
});

test('the runs of a font’s map make so many codes and no more', () => {
  const runs = `${'<000000> <00ffff> <0041>\n'.repeat(4)}<010000> <010000> <005A>`;
  const map = `1 begincodespacerange <000000> <ffffff> endcodespacerange 5 beginbfrange ${runs} endbfrange`;
  const fonts = '/Resources << /Font << /F 5 0 R >> >>';
  const font = [pdfObject(5, '<< /Type /Font /Subtype /Type0 /ToUnicode 6 0 R >>'), pdfObject(6, '', map, true)];
  assert.equal(readFirst(page('4 0 R', fonts), pdfObject(4, '', 'BT /F 1 Tf <000000> Tj <010000> Tj ET'), ...font).text, 'A');
});
