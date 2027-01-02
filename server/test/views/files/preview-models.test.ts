// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the previews read: Markdown's parts and links, HTML as Markdown, the rows of a JSON tree, presentations and PDF.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readJson, type JsonReaderNode } from '@axiboard/shared/json-reader';
import * as jsonc from 'jsonc-parser';
import { readDeck } from '../../../src/views/files/preview/deck';
import { htmlToMarkdown } from '../../../src/views/files/preview/html-markdown';
import { firstOpen, jsonRows } from '../../../src/views/files/preview/json-rows';
import { previewKind } from '../../../src/views/files/preview/kind';
import { readMarkdown } from '../../../src/views/files/preview/markdown-doc';
import { destinationOf, linksIn } from '../../../src/views/files/preview/markdown-links';
import { tokensOf } from '../../../src/views/files/preview/markup';
import { Pieces } from '../../../src/views/files/preview/pieces';
import { readPdf } from '../../../src/views/files/preview/pdf';
import { readValue } from '../../../src/views/files/preview/pdf-syntax';
import { readSlide } from '../../../src/views/files/preview/slide';
import { openZip } from '../../../src/views/files/preview/zip';
import { deck, emptyDeck, helloPdf, pdfObject, pdfOf, zip } from '../../support/documents';
import { assertInOrder } from '../../support/in-order';

test('which files have a preview', () => {
  assert.deepEqual(['a.md', 'A.MDX', 'x.markdown', 'c.json', 't.jsonc', 'p.html', 'p.HTM', 'a.ts'].map(previewKind), ['markdown', 'markdown', 'markdown', 'json', 'json', 'html', 'html', null]);
});

test('HTML and XML are read as tags and texts', () => {
  const tokens = tokensOf('<a href="x>y" b c=\'1\' d=2>t</a><!-- c --><![CDATA[<z>]]><!DOCTYPE html><?xml?>1 < 2 &amp; &#65;&#x41; &nope; &#x110000;<br/><script>a<b</script><style>x');
  const names = tokens.map((token) => (token.kind === 'text' ? token.text : `${token.kind} ${token.name}`));
  assert.deepEqual(names, ['open a', 't', 'close a', '<z>', '1 ', '< 2 & AA &nope; &#x110000;', 'open br', 'open script', 'close script', 'open style']);
  const [first] = tokens;
  assert.deepEqual(first?.kind === 'open' ? [...first.attributes] : [], [
    ['href', 'x>y'],
    ['b', ''],
    ['c', '1'],
    ['d', '2'],
  ]);
  assert.deepEqual(
    tokensOf('<a href="x>').map((token) => token.kind),
    ['text'],
  );
  assert.deepEqual(
    tokensOf('<p').map((token) => token.kind),
    ['text'],
  );
  assert.deepEqual(tokensOf('<!-- open').length, 0);
});

test('the links of a line of Markdown', () => {
  const definitions = new Map([
    ['ref', 'R'],
    ['s', 'S'],
  ]);
  const line = '[a](b) ![i](c.png "t") `[no](x)` [![badge](b.svg)](u) <https://x.y/> see https://z.w/p. [r][Ref] [Ref] [s][] [miss][gone] \\[esc](n) <a href="h1">A</a> <img src="p.png" alt="P"> <link href="l"> <a>n</a> ``a`` [open [a](b xhttps://no';
  const found = linksIn(line, definitions).map(({ text, href, picture }) => `${picture ? '!' : ''}${text}>${href}`);
  assert.deepEqual(found, ['a>b', '!i>c.png', 'badge>u', '!badge>b.svg', 'https://x.y/>https://x.y/', 'https://z.w/p>https://z.w/p', 'r>R', 'Ref>R', 's>S', 'h1>h1', '!P>p.png']);
  assert.deepEqual(linksIn('[a](b', definitions), []);
  assert.deepEqual(linksIn('[a][b and <x and `open', definitions), []);
  assert.equal(destinationOf('<my file.md>'), 'my file.md');
  assert.equal(destinationOf('x "title"'), 'x');
});

const DOCUMENT = ['# Title `x` ##', 'intro [link](a.md) [r] [ref][r]', '', '![pic](p.png)', '', 'Setext head', '---', '~~~', '# not a heading [no](z)', '```', '~~~', '<a name="here"></a>', '## _Title_ [x](y)', '- item', '---', '[r]: http://example.test', '    [code]: x', '[^1]: note'].join('\n');

test('a Markdown document is cut at its headings and pictures, with its anchors and links', () => {
  const doc = readMarkdown(DOCUMENT);
  assert.deepEqual(
    doc.parts.map((part) => part.kind),
    ['text', 'picture', 'text', 'text'],
  );
  assert.deepEqual(
    [...doc.anchors],
    [
      ['here', 'md:2'],
      ['title-x', 'md:0'],
      ['setext-head', 'md:2'],
      ['title-x-1', 'md:3'],
    ],
  );
  assert.deepEqual(
    doc.links.map((link) => link.href),
    ['a.md', 'http://example.test', 'http://example.test', 'p.png', 'y'],
  );
  assert.equal(readMarkdown('').parts.length, 0);
});

const PAGE = `<html><head><title>T</title><style>p{}</style></head><body>
<h2>Head &amp; *two*</h2>
<p>A <strong>bold</strong> and <em>it</em> <code>x_y</code> <a href="a b(1).md">link</a><br>next</p>
<ul><li>one<ol><li>two</li></ol></li><li></li></ul>
<blockquote>quoted</blockquote>
<pre>
  keep <b>not</b><br>this
</pre>
<hr>
<table><tr><th>h1</th><th>h2</th></tr><tr><td>a|b</td></tr></table>
<table></table></table>
<img src="i.png" alt="pic"><img src="data:x" alt="inline"><img src="data:y"><img>
<a href="">empty</a><a>noattr</a></a>
<li>loose</li>
<div><a href="u"><p>block link</p></a></div>
<svg/><select><option>no</option></select></noscript>
<pre>open`;

test('an HTML page keeps its structure as Markdown', () => {
  const markdown = htmlToMarkdown(PAGE);
  assertInOrder(
    markdown,
    '## Head & \\*two\\*',
    'A **bold** and *it* `x_y` [link](a%20b%281%29.md)',
    'next',
    '- one',
    '1. two',
    '> quoted',
    '```\n  keep not\nthis\n```',
    '---',
    '| h1 | h2 |\n| --- | --- |\n| a\\|b |  |',
    '![pic](i.png)\\[picture: inline\\]',
    'emptynoattr',
    '- loose',
    'block link',
    '[u](u)',
    '```\nopen\n```',
  );
  assert.doesNotMatch(markdown, /\bT\b|no\b$|option/m);
});

test('a head left open ends at the body, and a table keeps each cell to one line', () => {
  assert.equal(htmlToMarkdown('<head><title>T</title><body><p>x</p>'), 'x');
  const cells = '<table><tr><td><h1>A</h1><p>B</p><ul><li>C</li></ul><table><tr><td>D</td></tr></table></td><td>E<td>F</tr></table><td>G</td>';
  assert.equal(htmlToMarkdown(cells), '| A B C D | E | F |\n| --- | --- | --- |\n\nG');
});

const rootOf = (text: string): JsonReaderNode => {
  const parsed = readJson(jsonc, text);
  assert.ok(parsed.ok);
  return parsed.root;
};

test('the rows of a JSON tree open, page and mark repeated keys', () => {
  const root = rootOf(`{"a":1,"a":{"x":[]},"list":[${Array.from({ length: 501 }, () => 0).join()}]}`);
  const open = firstOpen(root);
  const rows = jsonRows(root, { open, pages: new Map() });
  assert.deepEqual(
    rows.slice(0, 4).map((row) => [row.title, row.detail, row.open]),
    [
      ['{', '3 keys', true],
      ['"a": 1', 'duplicate key', null],
      ['"a": {', 'duplicate key · 1 key', true],
      ['"x": []', '', null],
    ],
  );
  const more = rows.find((row) => row.more !== null);
  assert.equal(more?.title, 'Show 1 more (1 left)');
  assert.equal(
    jsonRows(root, { open, pages: new Map([['/list', 1000]]) }).some((row) => row.more !== null),
    false,
  );
  assert.equal(jsonRows(root, { open: new Set(), pages: new Map() })[0]?.title, '{…}');
  assert.deepEqual([...firstOpen(rootOf('1'))], ['']);
  assert.deepEqual([...firstOpen(rootOf(`[${Array.from({ length: 21 }, () => '[]').join()}]`))], ['']);
  assert.equal(jsonRows(rootOf('{}'), { open, pages: new Map() })[0]?.title, '{}');
  assert.equal(jsonRows(rootOf('{"k":{}}'), { open: new Set(['']), pages: new Map() })[1]?.title, '"k": {}');
  assert.equal(jsonRows(rootOf('[[1]]'), { open: new Set(['']), pages: new Map() })[1]?.title, '0: […]');
});

test('a presentation gives its slides with their titles, text, tables, pictures and notes', () => {
  const [first, second, ...others] = readDeck(deck(Buffer.from('image'))).slides;
  assert.equal(others.length, 0);
  assert.ok(first);
  assert.equal(first.title, 'Tides & waves');
  assert.equal(first.markdown, '- One more\n  - Two\nBare\n\nbox\n- dot\n- number\n\n| h |\n| --- |\n| v |');
  assert.deepEqual(first.pictures, [Buffer.from('image').toString('base64')]);
  assert.equal(first.notes, '- Say this');
  assert.deepEqual([second?.title, second?.markdown, second?.notes, second?.pictures], ['Second', '', '', []]);
  assert.throws(() => readDeck(emptyDeck()), /no slides/);
});

test('a slide that is odd loses nothing that can be read', () => {
  const odd = '<a:p><a:r><a:t>outside</a:t></a:r></a:p></a:tc></p:sp></a:tbl><a:br/><a:t/><a:p><a:t></a:p>x<a:tc/><a:tc><a:p><a:r><a:t>c</a:t></a:r></a:p></a:tc>';
  assert.deepEqual(readSlide(odd), { title: '', markdown: '', pictures: [] });
});

test('a slide’s title reads as written, and what is drawn as Markdown is escaped', () => {
  const slide = '<p:sp><p:ph type="title"/><a:p><a:t>a_b</a:t></a:p></p:sp><a:tbl><a:tr><a:tc><a:p><a:t>c|d</a:t></a:p></a:tc></a:tr></a:tbl>';
  assert.deepEqual(readSlide(slide), { title: 'a_b', markdown: '| c\\|d |\n| --- |', pictures: [] });
  // A relationship may say no type.
  const bare = zip({
    'ppt/presentation.xml': '<p:sldId r:id="rId1"/>',
    'ppt/_rels/presentation.xml.rels': '<Relationship Id="rId1" Target="slides/slide1.xml"/>',
    'ppt/slides/slide1.xml': '<p:sld/>',
  });
  assert.equal(readDeck(bare).slides.length, 1);
});

test('a zip gives its files, and says when it is damaged or packed another way', () => {
  assert.equal(openZip(zip({ 'a.txt': 'hi' }))('a.txt')?.toString(), 'hi');
  assert.equal(openZip(zip({ 'a.txt': 'hi' }, 0))('a.txt')?.toString(), 'hi');
  assert.equal(openZip(zip({}))('a.txt'), undefined);
  assert.throws(() => openZip(zip({ 'a.txt': 'hi' }, 12))('a.txt'), /packed in a way/);
  assert.throws(() => openZip(Buffer.from('not a zip at all, not even close')), /damaged/);
  const broken = zip({ 'a.txt': 'hi' });
  broken.writeUInt32LE(0, broken.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])));
  assert.throws(() => openZip(broken), /damaged/);
});

const CMAP = '/CIDInit begin 1 begincodespacerange <0000> <FFFF> endcodespacerange 2 beginbfchar <0001> <0041> <0002> <0042> endbfchar 1 beginbfrange <0003> <0005> <0061> endbfrange 1 beginbfrange <0010> <0011> [<0058> <0059>] endbfrange endcmap';

const PACKED = '<< /Type /Font /Subtype /Type1 >> << /Type /Font /Subtype /Type0 >>';

function rich(): Buffer {
  const first = 'BT /F1 12 Tf 1 0 0 1 72 700 Tm (Hello) Tj 0 -20 Td (World \\(x\\) \\101\\n) Tj T* [(Ti) -300 (des) 20 (!) () ] TJ ET BT /F1 12 Tf 200 640 TD (far) Tj 300 0 Td (off) " /F4 10 Tf (gone) Tj ET q BI /W 1 ID \x00\x01 EI Q';
  const second = 'BT /F2 10 Tf 10 10 Td <00010002000300040005001000 99> Tj ET';
  return pdfOf(
    pdfObject(1, '<< /Type /Catalog /Pages 2 0 R >>'),
    pdfObject(2, '<< /Type /Pages /Kids [3 0 R 6 0 R 3 0 R 30 0 R] /Resources << /Font << /F1 12 0 R /F4 13 0 R >> >> /Count 2 >>'),
    pdfObject(3, '<< /Type /Page /Contents 4 0 R >>'),
    pdfObject(4, '', first, true),
    pdfObject(6, '<< /Type /Page /Contents [7 0 R 8 0 R] /Resources << /Font << /F2 9 0 R >> /XObject << /X 10 0 R /O 14 0 R /I 15 0 R >> >> >>'),
    pdfObject(7, '', second),
    pdfObject(8, '', '/X Do /O Do /Missing Do /I Do', true),
    pdfObject(9, '<< /Type /Font /Subtype /Type0 /ToUnicode 11 0 R >>'),
    pdfObject(10, '/Subtype /Form /Resources << /Font << /F3 9 0 R >> /XObject << /X 10 0 R >> >>', 'BT /F3 10 Tf 0 -40 Td <0001> Tj ET /X Do'),
    pdfObject(11, '', CMAP, true),
    pdfObject(14, '/Subtype /Image', 'BT (no) Tj ET'),
    pdfObject(15, '/Subtype /Form', "BT /F1 10 Tf 0 -80 Td (\\223hi\\224) ' ET", true),
    // Two objects in a stream of objects: the places are counted from the first one.
    pdfObject(16, '/Type /ObjStm /N 2 /First 10', `12 0 13 34${PACKED}`),
  );
}

test('a PDF gives the text of each page, with the fonts’ own characters', () => {
  const pdf = readPdf(rich());
  assert.equal(pdf.pages, 2);
  assertInOrder(pdf.read(0).text, 'Hello\nWorld (x) A', 'Ti des!', 'far', 'off');
  assert.doesNotMatch(pdf.read(0).text, /gone/);
  assertInOrder(pdf.read(1).text, 'ABabcX', 'AAAA', '“hi”');
  assert.equal(pdf.read(9).text, '');
  const hello = readPdf(helloPdf());
  assert.deepEqual([hello.pages, hello.read(0).text, hello.read(1).text], [2, 'Hello', '']);
});

test('a PDF that cannot be read says why', () => {
  assert.throws(() => readPdf(Buffer.from('GIF89a')), /not a PDF/);
  assert.throws(() => readPdf(pdfOf(pdfObject(1, '<< /Type /Catalog >>'))), /cannot be read/);
  assert.throws(() => readPdf(pdfOf(pdfObject(1, '<< /A 1 >>'))), /cannot be read/);
  assert.throws(() => readPdf(pdfOf('trailer << /Encrypt 9 0 R >>')), /encrypted/);
  assert.throws(() => readPdf(pdfOf(pdfObject(1, '/Type /XRef /Encrypt 2 0 R', 'x'), 'trailer 5')), /encrypted/);
});

test('streams with no length, no end or a packing of another kind', () => {
  const catalog = pdfObject(1, '<< /Type /Catalog /Pages 2 0 R >>') + pdfObject(2, '<< /Kids [3 0 R] >>');
  const page = (contents: string): string => pdfObject(3, `<< /Contents ${contents} >>`);
  const text = (...objects: readonly string[]): string => readPdf(pdfOf(catalog, ...objects)).read(0).text;
  assert.equal(text(page('4 0 R'), '4 0 obj << >> stream\r\n(a) Tj\nendstream endobj\n'), 'a');
  assert.equal(text(page('4 0 R'), '4 0 obj << >> stream\n(b) Tj'), 'b');
  assert.equal(text(page('4 0 R'), pdfObject(4, '/Filter /DCTDecode', '(c) Tj')), '');
  assert.equal(text(page('4 0 R'), pdfObject(4, '/Filter [/FlateDecode]', '(d) Tj')), '');
  assert.equal(text(page('4 0 R'), pdfObject(4, '<< >>')), '');
  assert.equal(text(page('(x)')), '');
  assert.equal(text(page('4 0 R'), pdfObject(4, '', '/F9 0 Tf (e) Tj 0 0 0 0 0 0 Tm (f) Tj')), 'ef');
});

test('the values of a PDF', () => {
  const valueOf = (source: string): unknown => readValue(source, 0).value;
  assert.deepEqual(valueOf('% c\n <41 4>'), { bytes: 'A@' });
  assert.deepEqual(valueOf('<41'), { bytes: 'A' });
  assert.deepEqual(valueOf('(a(b)c\\t\\q)'), { bytes: 'a(b)c\tq' });
  assert.deepEqual(valueOf('/A#20B'), { name: 'A B' });
  assert.deepEqual(valueOf('[1 0 R -2.5 true ]'), [{ ref: 1 }, -2.5, { word: 'true' }]);
  assert.deepEqual(valueOf('<< /A 1 /B >>'), new Map([['A', 1]]));
  assert.deepEqual(valueOf('['), []);
  assert.deepEqual(valueOf(')'), { word: ')' });
  assert.ok(Array.isArray(valueOf('['.repeat(100))));
});

test('links, attributes and headings that are not quite whole', () => {
  assert.deepEqual(
    linksIn('[a\\]b](c)', new Map()).map((link) => link.href),
    ['c'],
  );
  const attributes = (source: string): (readonly [string, string])[] => {
    const [first] = tokensOf(source);
    return first?.kind === 'open' ? [...first.attributes] : [];
  };
  // A quote that does not close, and no value after the sign.
  assert.deepEqual(attributes('<a " x=">'), [['x', '']]);
  assert.deepEqual(attributes('<a href= >'), [['href', '']]);
  // A link inside a label is not read twice, one written as HTML adds nothing, and a picture with words is no part of its own.
  const doc = readMarkdown('# [![l](a.png)](https://x.example) <a href="y">z</a>\n\n![a](b.png) and more\n\n![broken\n');
  assert.deepEqual(
    doc.parts.map((part) => part.kind),
    ['text'],
  );
  assert.equal(doc.anchors.size, 1);
});

test('a PDF written oddly gives what can be read', () => {
  const catalog = pdfObject(1, '<< /Type /Catalog /Pages 2 0 R >>') + pdfObject(2, '<< /Kids [3 0 R] >>') + pdfObject(3, '<< /Contents 4 0 R >>');
  const text = (content: string): string => readPdf(pdfOf(catalog, pdfObject(4, '', content))).read(0).text;
  assert.equal(text('BT 0 700 Td (a) Tj 200 0 Td (b) Tj ET'), 'a b');
  assert.equal(text('BT (x) TJ (c) Tj ET'), 'c');
  assert.equal(text('BT /a /b Td (d) Tj ET'), 'd');
  assert.equal(text('BT (e) Tj ET BI /W 1 ID zz'), 'e');
  assert.equal(readPdf(pdfOf(catalog, '4 0 obj [1] stream\n(f) Tj\nendstream endobj\n')).read(0).text, '');
});

test('a text written in pieces says how it ends, loses the spaces at its end, and gives its parts back', () => {
  const pieces = new Pieces();
  pieces.trimEnd();
  assert.equal(pieces.endsWith(' '), false);
  for (const piece of ['a ', '', 'b ', ' ', '\n']) pieces.add(piece);
  assert.equal(pieces.count, 4);
  assert.equal(pieces.endsWith('\n'), true);
  pieces.trimEnd();
  assert.deepEqual([pieces.count, pieces.take(1), pieces.take(), pieces.count], [2, 'b', 'a ', 0]);
});

test('a "<" outside quotes ends the look for the end of a tag', () => {
  assert.deepEqual(
    tokensOf('<a <b>').map((token) => (token.kind === 'text' ? token.text : token.name)),
    ['<a ', 'b'],
  );
});

test('a page made to be slow or huge is read: very many rows, a very wide one, lists and quotes very deep', () => {
  assert.equal(htmlToMarkdown(`<table>${'<tr><td>x'.repeat(200_000)}`).split('\n').length, 200_001);
  const wide = htmlToMarkdown(`<table><tr>${'<td>a'.repeat(400)}${'<tr><td>b'.repeat(400)}`).split('\n');
  assert.deepEqual([wide[1]?.split('---').length, wide.at(-1)], [401, '| b |']);
  assert.equal(htmlToMarkdown(`${'<ul>'.repeat(30)}<li>x`), `${' '.repeat(60)}- x`);
  assert.equal(htmlToMarkdown(`${'<blockquote>'.repeat(30)}<p>x`), `${'> '.repeat(20)}x`);
});

test('a bullet of a slide is no deeper than PowerPoint has them', () => {
  const at = (level: string): string => readSlide(`<p:sp><p:ph type="body"/><a:p><a:pPr lvl="${level}"/><a:r><a:t>x</a:t></a:r></a:p></p:sp>`).markdown;
  assert.deepEqual([at('1000000000'), at('-1'), at('2')], [`${'  '.repeat(8)}- x`, '- x', '    - x']);
});
