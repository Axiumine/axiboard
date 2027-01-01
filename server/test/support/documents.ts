// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Made-up documents for the previews: a zip archive, a small PowerPoint presentation and small PDF files.
import { deflateRawSync, deflateSync } from 'node:zlib';

const DEFLATED = 8;

interface Packed {
  readonly name: Buffer;
  readonly data: Buffer;
  readonly size: number;
  readonly offset: number;
}

function local(name: string, content: Buffer, method: number, offset: number): { bytes: Buffer; entry: Packed } {
  const data = method === DEFLATED ? deflateRawSync(content) : content;
  const label = Buffer.from(name);
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(method, 8);
  header.writeUInt32LE(data.length, 18);
  header.writeUInt16LE(label.length, 26);
  return { bytes: Buffer.concat([header, label, data]), entry: { name: label, data, size: content.length, offset } };
}

function central({ name, data, size, offset }: Packed, method: number): Buffer {
  const header = Buffer.alloc(46);
  header.writeUInt32LE(0x02014b50, 0);
  header.writeUInt16LE(method, 10);
  header.writeUInt32LE(data.length, 20);
  header.writeUInt32LE(size, 24);
  header.writeUInt16LE(name.length, 28);
  header.writeUInt32LE(offset, 42);
  return Buffer.concat([header, name]);
}

export function zip(files: Readonly<Record<string, string | Buffer>>, method: number = DEFLATED): Buffer {
  const parts: Buffer[] = [];
  const entries: Packed[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const made = local(name, Buffer.from(content), method, offset);
    parts.push(made.bytes);
    entries.push(made.entry);
    offset += made.bytes.length;
  }
  const directory = Buffer.concat(entries.map((entry) => central(entry, method)));
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}

const paragraph = (text: string, properties = ''): string => `<a:p>${properties}<a:r><a:t>${text}</a:t></a:r></a:p>`;
const shape = (placeholder: string, body: string): string => `<p:sp><p:nvSpPr><p:nvPr>${placeholder}</p:nvPr></p:nvSpPr><p:txBody>${body}</p:txBody></p:sp>`;
const cell = (text: string): string => `<a:tc><a:txBody>${paragraph(text)}</a:txBody></a:tc>`;
const picture = (id: string): string => `<p:pic><p:blipFill><a:blip r:embed="${id}"/></p:blipFill></p:pic>`;
const relationship = ([id, type, target]: readonly [string, string, string]): string => `<Relationship Id="${id}" Type="http://x/${type}" Target="${target}"/>`;
const relationships = (list: readonly [string, string, string][]): string => `<Relationships>${list.map(relationship).join('')}</Relationships>`;

const FIRST = [
  '<?xml version="1.0"?><p:sld><p:cSld><p:spTree>',
  shape('<p:ph type="title"/>', paragraph('Tides &amp; waves')),
  shape('<p:ph idx="1"/>', `<a:p><a:r><a:t>One</a:t></a:r><a:br/><a:r><a:t>more</a:t></a:r></a:p>${paragraph('Two', '<a:pPr lvl="1"/>')}${paragraph('Bare', '<a:pPr><a:buNone/></a:pPr>')}<a:p/>`),
  shape('', paragraph('box') + paragraph('dot', '<a:pPr><a:buChar char="x"/></a:pPr>') + paragraph('number', '<a:pPr><a:buAutoNum/></a:pPr>')),
  shape('<p:ph type="sldNum"/>', paragraph('7')),
  `<p:graphicFrame><a:tbl><a:tr>${cell('h')}</a:tr><a:tr>${cell('v')}</a:tr></a:tbl></p:graphicFrame>`,
  picture('rId2'),
  picture('rId3'),
  picture('rId9'),
  '</p:spTree></p:cSld></p:sld>',
].join('');

const SECOND = `<p:sld>${shape('<p:ph type="ctrTitle"/>', paragraph('Second'))}</p:sld>`;
const NOTES = `<p:notes>${shape('<p:ph type="body"/>', paragraph('Say this'))}${shape('<p:ph type="sldNum"/>', paragraph('1'))}</p:notes>`;

const slideId = (id: string, at: number): string => `<p:sldId id="${256 + at}" r:id="${id}"/>`;
const slideIds = (ids: readonly string[]): string => `<p:presentation><p:sldIdLst>${ids.map(slideId).join('')}</p:sldIdLst></p:presentation>`;

/** Two slides, the first with a picture and notes, and a third that names no part. */
export function deck(image: Buffer): Buffer {
  return zip({
    'ppt/presentation.xml': slideIds(['rId1', 'rId2', 'nope']),
    'ppt/_rels/presentation.xml.rels': relationships([
      ['rId1', 'slide', 'slides/slide1.xml'],
      ['rId2', 'slide', '/ppt/slides/slide2.xml'],
    ]),
    'ppt/slides/slide1.xml': FIRST,
    'ppt/slides/_rels/slide1.xml.rels': relationships([
      ['rId2', 'image', '../media/image1.png'],
      ['rId3', 'image', '../media/missing.png'],
      ['rId4', 'notesSlide', '../notesSlides/./notesSlide1.xml'],
    ]),
    'ppt/slides/slide2.xml': SECOND,
    'ppt/notesSlides/notesSlide1.xml': NOTES,
    'ppt/media/image1.png': image,
  });
}

export const emptyDeck = (): Buffer => zip({ 'ppt/presentation.xml': slideIds([]) });

/** One slide with no title, and no notes. */
export const plainDeck = (): Buffer =>
  zip({
    'ppt/presentation.xml': slideIds(['rId1']),
    'ppt/_rels/presentation.xml.rels': relationships([['rId1', 'slide', 'slides/slide1.xml']]),
    'ppt/slides/slide1.xml': `<p:sld>${shape('', paragraph('only text'))}</p:sld>`,
  });

/** An object of a PDF; `stream` is written after its dictionary, packed with Flate when asked. */
export function pdfObject(id: number, dictionary: string, stream?: string, packed = false): string {
  if (stream === undefined) return `${id} 0 obj ${dictionary} endobj\n`;
  const data = packed ? deflateSync(Buffer.from(stream, 'latin1')).toString('latin1') : stream;
  const filter = packed ? ' /Filter /FlateDecode' : '';
  return `${id} 0 obj << ${dictionary}${filter} /Length ${data.length} >>\nstream\n${data}\nendstream endobj\n`;
}

export const pdfOf = (...objects: readonly string[]): Buffer => Buffer.from(`%PDF-1.7\n% made up\n${objects.join('')}%%EOF`, 'latin1');

/** One page that says Hello. */
export function helloPdf(text = 'Hello'): Buffer {
  return pdfOf(pdfObject(1, '<< /Type /Catalog /Pages 2 0 R >>'), pdfObject(2, '<< /Type /Pages /Kids [3 0 R 5 0 R] >>'), pdfObject(3, '<< /Type /Page /Contents 4 0 R >>'), pdfObject(4, '', `BT 72 700 Td (${text}) Tj ET`, true), pdfObject(5, '<< /Type /Page >>'));
}
