// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the bytes a font shows stand for: by its ToUnicode map where it has one; a simple font without one is read as
// Windows Latin-1, which most are close to. A composed font without a map says nothing of its characters.
import { bytesOf, isDict, isList, nameOf, readValue, wordOf, type PdfValue } from './pdf-syntax';
import type { PdfFile } from './pdf-file';

export interface Font {
  /** The text a string of the font shows. */
  readonly text: (bytes: string) => string;
}

/** What Windows puts where Latin-1 has control characters. */
const WINDOWS: ReadonlyMap<number, string> = new Map([
  [0x80, '€'],
  [0x85, '…'],
  [0x91, '‘'],
  [0x92, '’'],
  [0x93, '“'],
  [0x94, '”'],
  [0x95, '•'],
  [0x96, '–'],
  [0x97, '—'],
  [0x99, '™'],
]);

/** The most characters one string of a page gives: one more than a page shows, to tell that it was cut. */
export const MOST_TEXT = 1024 * 1024;
/** What one code stands for is a letter, or a few joined in one. */
const MOST_GLYPH_BYTES = 64;

const latin = (bytes: string): string => Array.from(bytes.slice(0, MOST_TEXT + 1), (char) => WINDOWS.get(char.charCodeAt(0)) ?? char).join('');

/** The bytes of a string as a number. */
const codeOf = (bytes: string): number => Array.from(bytes, (char) => char.charCodeAt(0)).reduce((code, byte) => code * 256 + byte, 0);

/** The UTF-16 text a map gives for a code. */
function utf16(bytes: string): string {
  let text = '';
  for (let at = 0; at + 1 < Math.min(bytes.length, MOST_GLYPH_BYTES); at += 2) text += String.fromCharCode(bytes.charCodeAt(at) * 256 + bytes.charCodeAt(at + 1));
  return text;
}

interface CharacterMap {
  readonly codes: Map<number, string>;
  /** How many bytes a code takes. */
  width: number;
  /** How many more codes the runs of the map may make. */
  left: number;
}

/** A run of codes: each to the character after the one before, or to the text listed for it. */
const MOST_IN_A_RANGE = 65_536;
/** What all the runs of one map make at most: a line of a few bytes makes a whole run. */
const MOST_CODES = 4 * MOST_IN_A_RANGE;

function range(map: CharacterMap, [low, high, to]: readonly PdfValue[]): void {
  const first = codeOf(bytesOf(low));
  const count = Math.min(codeOf(bytesOf(high)) - first + 1, MOST_IN_A_RANGE, map.left);
  map.left -= Math.max(0, count);
  const start = utf16(bytesOf(to));
  for (let step = 0; step < count; step += 1) {
    const listed = isList(to) ? utf16(bytesOf(to[step])) : start.slice(0, -1) + String.fromCharCode(start.charCodeAt(start.length - 1) + step);
    map.codes.set(first + step, listed);
  }
}

function entries(map: CharacterMap, end: string, found: readonly PdfValue[]): void {
  if (end === 'endcodespacerange') map.width = Math.max(1, bytesOf(found[0]).length);
  if (end === 'endbfchar') {
    for (let at = 0; at + 1 < found.length; at += 2) map.codes.set(codeOf(bytesOf(found[at])), utf16(bytesOf(found[at + 1])));
  }
  if (end === 'endbfrange') {
    for (let at = 0; at + 2 < found.length; at += 3) range(map, found.slice(at, at + 3));
  }
}

function characterMap(source: string): CharacterMap {
  const map: CharacterMap = { codes: new Map(), width: 1, left: MOST_CODES };
  let found: PdfValue[] = [];
  for (let at = 0; at < source.length;) {
    const { value, end } = readValue(source, at);
    at = end;
    const word = wordOf(value);
    if (word.startsWith('begin')) found = [];
    else if (word.startsWith('end')) entries(map, word, found);
    else found.push(value);
  }
  return map;
}

function mapped({ codes, width }: CharacterMap, bytes: string): string {
  let text = '';
  for (let at = 0; at < bytes.length && text.length <= MOST_TEXT; at += width) text += codes.get(codeOf(bytes.slice(at, at + width))) ?? '';
  return text;
}

/** `streamOf` gives the bytes of a stream, as far as the page may still read. */
export function fontOf(file: PdfFile, value: PdfValue | undefined, streamOf: (value: PdfValue | undefined) => string): Font {
  const font = file.follow(value);
  if (!isDict(font)) return { text: latin };
  const source = streamOf(font.get('ToUnicode'));
  if (source === '') return { text: nameOf(font.get('Subtype')) === 'Type0' ? () => '' : latin };
  const map = characterMap(source);
  return { text: (bytes) => mapped(map, bytes) };
}
