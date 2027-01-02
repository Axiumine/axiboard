// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The links written as plain text in a terminal: web addresses, the axiboard-ui://<id> of the interfaces that agents show,
// and files (terminal-links.ts). The page of the phone's terminal finds here what is under a finger.
import { GENUI_ID_PATTERN } from './chat/genui';
import { findFileReferences, logicalLine } from './terminal-links';
import type { CellRange, XtermTerminal } from './terminal-links';

/** An `axiboard-ui://<id>` in a text: its id, and where it starts and ends (end exclusive). */
type GenUiMatch = { id: string; start: number; end: number };

/** `target`: the address, the id of the interface, or the file as it is written. */
type TextLink = { kind: 'web' | 'ui' | 'file'; target: string };
type FoundLink = TextLink & { start: number; end: number };
type PlacedLink = TextLink & { range: CellRange };

/** Every `axiboard-ui://<id>` in a text, in order. The id is exactly ten letters and digits: a longer run is not an id. */
function findGenUiLinks(text: string): GenUiMatch[] {
  // eslint-disable-next-line security/detect-non-literal-regexp -- built from GENUI_ID_PATTERN, a constant of the app: nothing from outside is in it
  const matches = text.matchAll(new RegExp(`${GENUI_ID_PATTERN}(?![A-Za-z0-9])`, 'g'));
  return [...matches].map(({ 0: whole, 1: id = '', index }) => ({ id, start: index, end: index + whole.length }));
}

// What the desktop's terminal takes for a web address (xterm's addon-web-links): up to a blank, a quote or a bracket, without
// the punctuation that a sentence puts after it.
const WEB_ADDRESS = /https?:\/\/[^\s"'!*(){}|\\^<>`]+/gi;
const AFTER_ADDRESS = new Set([':', ',', '.', '?', '~', '[', ']']);

function findWebLinks(text: string): FoundLink[] {
  const links: FoundLink[] = [];
  for (const { 0: whole, index } of text.matchAll(WEB_ADDRESS)) {
    let length = whole.length;
    while (AFTER_ADDRESS.has(whole.charAt(length - 1))) length--;
    const target = whole.slice(0, length);
    if (/^https?:\/\/[^/]/i.test(target)) links.push({ kind: 'web', target, start: index, end: index + length });
  }
  return links;
}

/** The links of a text. A web address, or an interface's, comes before a file that could be read in it. */
function findTextLinks(text: string): FoundLink[] {
  const sure: FoundLink[] = [...findWebLinks(text), ...findGenUiLinks(text).map(({ id, start, end }): FoundLink => ({ kind: 'ui', target: id, start, end }))];
  const files = findFileReferences(text)
    .filter(({ start, end }) => !sure.some((link) => start < link.end && end > link.start))
    .map(({ reference, start, end }): FoundLink => ({ kind: 'file', target: reference, start, end }));
  return [...sure, ...files];
}

/** The links that reach row `y` of the buffer (from 1), with the cells they take. */
function textLinksAt(terminal: XtermTerminal, y: number): PlacedLink[] {
  const line = logicalLine(terminal, y);
  if (!line) return [];
  const { text, positions } = line;
  // Every character of the text has its cells: a slice of one reads them without saying there may be none.
  return findTextLinks(text)
    .flatMap(({ kind, target, start, end }) => positions.slice(start, start + 1).flatMap((first) => positions.slice(end - 1, end).map((last) => ({ kind, target, range: { start: first.start, end: last.end } }))))
    .filter(({ range }) => range.start.y <= y && range.end.y >= y);
}

/** The link on the cell at column `x` of row `y` (both from 1), or null. */
function textLinkAt(terminal: XtermTerminal, x: number, y: number): TextLink | null {
  const found = textLinksAt(terminal, y).find(({ range: { start, end } }) => (y > start.y || x >= start.x) && (y < end.y || x <= end.x));
  return found ? { kind: found.kind, target: found.target } : null;
}

/** What the address of a hyperlink (OSC 8) opens; null for one that the app does not open. */
function linkOfAddress(address: string): TextLink | null {
  const uri = address.trim();
  const [ui] = findGenUiLinks(uri);
  if (ui && ui.start === 0 && ui.end === uri.length) return { kind: 'ui', target: ui.id };
  return /^https?:\/\/[^/\s]\S*$/i.test(uri) ? { kind: 'web', target: uri } : null;
}

export { findGenUiLinks, findTextLinks, textLinksAt, textLinkAt, linkOfAddress };
export type { GenUiMatch, TextLink, PlacedLink };
