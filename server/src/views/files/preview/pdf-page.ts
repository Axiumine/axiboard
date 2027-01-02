// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The text of one page: what its content shows, in the order it is written, with a new line where the writing goes to
// another line and a space where it jumps along it. Columns and tables come out as the file orders them. A page has a
// limit on what is unpacked, read and written for it, and says when something was left out.
import { bytesOf, isDict, isList, nameOf, numberOf, readValue, wordOf, type PdfDict, type PdfValue } from './pdf-syntax';
import { fontOf, MOST_TEXT, type Font } from './pdf-font';
import { Pieces } from './pieces';
import type { Kept, PdfFile } from './pdf-file';

/** The text written so far, and where the writing is. */
class Writer {
  private readonly out = new Pieces();
  private size = 12;
  private scale = 1;
  private x = 0;
  private y = 0;
  /** Where the last string was, and about how far it went. */
  private shownY: number | undefined;
  private shownEnd = 0;
  /** How many characters there is still room for. */
  private room = MOST_TEXT;
  /** Something was shown that there was no room for. */
  cut = false;

  font(size: number): void {
    this.size = size || this.size;
  }

  place(x: number, y: number, scale: number): void {
    this.x = x;
    this.y = y;
    this.scale = scale || 1;
  }

  move(x: number, y: number): void {
    this.x += x * this.scale;
    this.y += y * this.scale;
  }

  next(): void {
    this.y -= this.size * this.scale;
  }

  /** As much of a text as there is room for. */
  private taken(text: string): string {
    const kept = text.slice(0, this.room);
    this.room -= kept.length;
    this.cut ||= kept.length < text.length;
    return kept;
  }

  show(shown: string): void {
    const text = this.taken(shown);
    if (text === '') return;
    const height = this.size * this.scale;
    const before = this.shownY;
    const sameLine = before !== undefined && Math.abs(this.y - before) <= height * 0.5;
    if (before !== undefined && !sameLine) {
      this.out.trimEnd();
      this.out.add('\n');
    } else if (sameLine && this.x - this.shownEnd > height * 0.15) this.gap();
    this.out.add(text);
    // Half its height a character: the widths of the font are not read.
    this.shownEnd = (sameLine ? Math.max(this.shownEnd, this.x) : this.x) + text.length * height * 0.5;
    this.shownY = this.y;
  }

  /** A space between the parts of one string, where its letters are set far apart. */
  gap(): void {
    if (!this.out.endsWith(' ')) this.out.add(' ');
  }

  text(): string {
    return this.out.take().trim();
  }
}

/** A jump inside a string this wide, in thousandths of the size, is a space between words. */
const WORD_GAP = -180;
const MOST_FORMS = 4;
/** The most of a page's content that is read, what is drawn again counted again. */
const MOST_CONTENT = 16 * 1024 * 1024;
/** The most that is unpacked to read one page. */
const MOST_UNPACKED = 32 * 1024 * 1024;

/** What may still be read for a page, and whether something was left out. */
interface Allowed {
  readonly kept: Kept;
  content: number;
  cut: boolean;
}

interface Reading {
  readonly file: PdfFile;
  readonly writer: Writer;
  readonly resources: PdfDict;
  /** The fonts of the page, each read once: by what its name stands for. */
  readonly fonts: Map<PdfValue | undefined, Font>;
  readonly allowed: Allowed;
  readonly deep: number;
}

/** The bytes of a stream, when the page may still read them. */
function streamOf({ file, allowed }: Reading, value: PdfValue | undefined): string {
  const held = file.stream(value, allowed.kept);
  if (held === null || held.length > allowed.content) {
    allowed.cut = true;
    return '';
  }
  allowed.content -= held.length;
  return held;
}

function entryOf(file: PdfFile, resources: PdfDict, kind: string, name: string): PdfValue | undefined {
  const table = file.follow(resources.get(kind));
  return isDict(table) ? table.get(name) : undefined;
}

function setFont(reading: Reading, [name, size]: readonly PdfValue[]): Font {
  const entry = entryOf(reading.file, reading.resources, 'Font', nameOf(name));
  const key = reading.file.follow(entry);
  const font = reading.fonts.get(key) ?? fontOf(reading.file, entry, (value) => streamOf(reading, value));
  reading.fonts.set(key, font);
  reading.writer.font(numberOf(size));
  return font;
}

function showParts({ writer }: Reading, font: Font, parts: PdfValue | undefined): void {
  if (!isList(parts)) return;
  for (const part of parts) {
    if (typeof part !== 'number') writer.show(font.text(bytesOf(part)));
    else if (part < WORD_GAP) writer.gap();
  }
}

/** Where a form or a picture drawn by name has its content. */
function drawForm(reading: Reading, [name]: readonly PdfValue[]): void {
  const reference = entryOf(reading.file, reading.resources, 'XObject', nameOf(name));
  const form = reading.file.follow(reference);
  if (reading.deep >= MOST_FORMS || !isDict(form) || nameOf(form.get('Subtype')) !== 'Form') return;
  const own = reading.file.follow(form.get('Resources'));
  const resources = isDict(own) ? own : reading.resources;
  readContent({ ...reading, resources, deep: reading.deep + 1 }, streamOf(reading, reference));
}

type Operator = (reading: Reading, operands: readonly PdfValue[], font: Font) => void;

const last = (operands: readonly PdfValue[]): PdfValue | undefined => operands.at(-1);

const showLine: Operator = ({ writer }, operands, font) => {
  writer.next();
  writer.show(font.text(bytesOf(last(operands))));
};

const OPERATORS: ReadonlyMap<string, Operator> = new Map<string, Operator>([
  ['Tj', ({ writer }, operands, font) => writer.show(font.text(bytesOf(last(operands))))],
  ["'", showLine],
  ['"', showLine],
  ['TJ', (reading, operands, font) => showParts(reading, font, last(operands))],
  ['Td', ({ writer }, [x, y]) => writer.move(numberOf(x), numberOf(y))],
  ['TD', ({ writer }, [x, y]) => writer.move(numberOf(x), numberOf(y))],
  ['T*', ({ writer }) => writer.next()],
  ['BT', ({ writer }) => writer.place(0, 0, 1)],
  ['Tm', ({ writer }, [, , , d, x, y]) => writer.place(numberOf(x), numberOf(y), Math.abs(numberOf(d)))],
  ['Do', (reading, operands) => drawForm(reading, operands)],
]);

/** Past the bytes of a picture written in the content itself. */
function pastImage(source: string, from: number): number {
  const end = /[\0\t\n\f\r ]EI(?=[\0\t\n\f\r ]|$)/.exec(source.slice(from));
  return end ? from + end.index + end[0].length : source.length;
}

function readContent(reading: Reading, source: string): void {
  let operands: PdfValue[] = [];
  // What is shown before a font is chosen is read as Latin-1.
  let font = fontOf(reading.file, undefined, () => '');
  for (let at = 0; at < source.length;) {
    const { value, end } = readValue(source, at);
    at = end;
    const word = wordOf(value);
    if (word === '') {
      operands.push(value);
      continue;
    }
    if (word === 'ID') at = pastImage(source, at);
    else if (word === 'Tf') font = setFont(reading, operands);
    else OPERATORS.get(word)?.(reading, operands, font);
    operands = [];
  }
}

export interface Page {
  readonly resources: PdfDict;
  readonly contents: PdfValue | undefined;
}

export interface PageRead {
  readonly text: string;
  /** Not all of the page is in it. */
  readonly cut: boolean;
}

export function readPage(file: PdfFile, { resources, contents }: Page): PageRead {
  const writer = new Writer();
  const allowed: Allowed = { kept: { streams: new Map(), room: MOST_UNPACKED }, content: MOST_CONTENT, cut: false };
  const reading: Reading = { file, writer, resources, fonts: new Map(), allowed, deep: 0 };
  const followed = file.follow(contents);
  const streams = isList(followed) ? followed : [contents];
  // The parts of a page's content are one content, cut anywhere between two words.
  readContent(reading, streams.map((one) => streamOf(reading, one)).join('\n'));
  return { text: writer.text(), cut: allowed.cut || writer.cut || !file.whole };
}
