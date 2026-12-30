// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The reader of icon markup (HtmlNodes.tsx): a string into a tree of elements and text.
import { present } from '../../../common/present';

interface TextNode {
  text: string;
}
export interface ElementNode {
  tag: string;
  attrs: [string, string][];
  children: Tree[];
}
export type Tree = TextNode | ElementNode;

export const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const ENTITIES: Record<string, string> = { amp: '&', quot: '"', lt: '<', gt: '>', apos: "'", nbsp: '\u00a0' };

function decode(text: string): string {
  return text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (whole, dec: string | undefined, hex: string | undefined, name: string | undefined) => {
    if (dec) return String.fromCodePoint(Number(dec));
    if (hex) return String.fromCodePoint(parseInt(hex, 16));
    return (name && ENTITIES[name.toLowerCase()]) || whole;
  });
}

const NAME = /[^\s=/>]+/y;

/** Where the reading is: the text, the next character and the elements still open. */
interface Reader {
  html: string;
  at: number;
  stack: ElementNode[];
}

const top = (reader: Reader): ElementNode => present(reader.stack.at(-1), 'open element');

/** The position after the next `mark` from `from`, or the end of the text when there is none. */
function after(html: string, mark: string, from: number): number {
  const end = html.indexOf(mark, from);
  return end < 0 ? html.length : end + mark.length;
}

function readText(reader: Reader): void {
  const { html, at } = reader;
  const end = html.indexOf('<', at);
  const stop = end < 0 ? html.length : end;
  top(reader).children.push({ text: decode(html.slice(at, stop)) });
  reader.at = stop;
}

function readClosingTag(reader: Reader): void {
  if (reader.stack.length > 1) reader.stack.pop();
  reader.at = after(reader.html, '>', reader.at);
}

/** What follows an attribute's name: `=value`, quoted or bare, or nothing. */
function readValue(reader: Reader): string {
  const { html } = reader;
  if (html[reader.at] !== '=') return '';
  reader.at += 1;
  const quote = html[reader.at];
  if (quote === '"' || quote === "'") {
    const start = reader.at + 1;
    const end = html.indexOf(quote, start);
    reader.at = after(html, quote, start);
    return html.slice(start, end < 0 ? html.length : end);
  }
  const start = reader.at;
  while (reader.at < html.length && !/[\s>]/.test(html.charAt(reader.at))) reader.at += 1;
  return html.slice(start, reader.at);
}

function readAttribute(reader: Reader, element: ElementNode): void {
  NAME.lastIndex = reader.at;
  const attr = NAME.exec(reader.html);
  if (!attr) {
    reader.at += 1;
    return;
  }
  reader.at = NAME.lastIndex;
  element.attrs.push([attr[0], decode(readValue(reader))]);
}

/** The attributes of a tag up to its end; true when it closes itself. */
function readAttributes(reader: Reader, element: ElementNode): boolean {
  const { html } = reader;
  for (;;) {
    // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- one character tested at a time, with nothing repeated
    while (reader.at < html.length && /\s/.test(html.charAt(reader.at))) reader.at += 1;
    if (reader.at >= html.length) return false;
    if (html[reader.at] === '>') {
      reader.at += 1;
      return false;
    }
    if (html[reader.at] === '/' && html[reader.at + 1] === '>') {
      reader.at += 2;
      return true;
    }
    if (html[reader.at] === '/') reader.at += 1;
    else readAttribute(reader, element);
  }
}

function readElement(reader: Reader): void {
  NAME.lastIndex = reader.at + 1;
  const named = NAME.exec(reader.html);
  if (!named) {
    top(reader).children.push({ text: '<' });
    reader.at += 1;
    return;
  }
  const element: ElementNode = { tag: named[0], attrs: [], children: [] };
  reader.at = NAME.lastIndex;
  const selfClosing = readAttributes(reader, element);
  top(reader).children.push(element);
  if (!selfClosing && !VOID.has(element.tag.toLowerCase())) reader.stack.push(element);
}

/** One step of the reading: text, a comment, a closing tag or an element. */
function readNext(reader: Reader): void {
  const { html, at } = reader;
  if (html[at] !== '<') readText(reader);
  else if (html.startsWith('<!--', at)) reader.at = after(html, '-->', at + 4);
  else if (html[at + 1] === '/') readClosingTag(reader);
  else readElement(reader);
}

/** Read `html` into a tree of elements and text (tags, quoted or bare attributes, void and self-closing elements, comments). */
export function read(html: string): Tree[] {
  const root: ElementNode = { tag: '', attrs: [], children: [] };
  const reader: Reader = { html, at: 0, stack: [root] };
  while (reader.at < html.length) readNext(reader);
  return root.children;
}
