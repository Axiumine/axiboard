// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The links in a line of a terminal, found as the desktop's terminal finds them: those the program named (OSC 8)
// first, then web addresses, the interfaces an agent showed (show_ui), and what looks like a file.
import { findFileReferences } from '@axiboard/shared/terminal-links';
import type { NamedLink } from './output-marks';
import type { Line, Span } from './scrollback';

export type LinkKind = 'web' | 'file' | 'interface';

export interface LinkHit extends Span {
  readonly kind: LinkKind;
  /** The address, the file as it is written (with its line and column), or the interface's own address. */
  readonly uri: string;
  /** What is on screen. */
  readonly text: string;
  readonly line: Line;
}

type Found = Omit<LinkHit, 'line' | 'text'>;

const ADDRESS = /https?:\/\/[^\s"'<>`]+/gi;
const SENTENCE_END = '.,;:!?*';
const BRACKETS: Readonly<Record<string, string>> = { ')': '(', ']': '[', '}': '{' };

const countOf = (text: string, mark: string): number => text.split(mark).length - 1;

/** An address without the punctuation a sentence puts after it, and the brackets that are not its own. */
export function trimmed(address: string): string {
  let end = address.length;
  for (;;) {
    const last = address.charAt(end - 1);
    const opening = BRACKETS[last];
    const alone = opening !== undefined && countOf(address.slice(0, end), last) > countOf(address.slice(0, end), opening);
    if (!alone && !SENTENCE_END.includes(last)) return address.slice(0, end);
    end -= 1;
  }
}

function kindOf(uri: string): LinkKind {
  if (/^https?:\/\//i.test(uri)) return 'web';
  return uri.startsWith('axiboard-ui://') ? 'interface' : 'file';
}

/** Every place of a link's words in a text. */
function namedIn(text: string, { uri, label }: NamedLink): Found[] {
  const found: Found[] = [];
  for (let at = text.indexOf(label); at >= 0; at = text.indexOf(label, at + label.length)) found.push({ kind: kindOf(uri), uri, start: at, end: at + label.length });
  return found;
}

function addresses(text: string): Found[] {
  return [...text.matchAll(ADDRESS)].map((match) => {
    const uri = trimmed(match[0]);
    return { kind: 'web', uri, start: match.index, end: match.index + uri.length };
  });
}

/** The address of a shown interface, as GENUI_ID_PATTERN of shared/chat/genui has it: ten letters and digits. */
const INTERFACE = /axiboard-ui:\/\/[A-Za-z0-9]{10}(?![A-Za-z0-9])/g;

const interfaces = (text: string): Found[] => [...text.matchAll(INTERFACE)].map((match) => ({ kind: 'interface', uri: match[0], start: match.index, end: match.index + match[0].length }));

const files = (text: string): Found[] => findFileReferences(text).map(({ reference, start, end }) => ({ kind: 'file', uri: reference, start, end }));

const overlaps = (one: Span, other: Span): boolean => one.start < other.end && other.start < one.end;

/** The links of a line, left to right, none over another: the first kind that claims a place keeps it. */
export function linksIn(line: Line, named: readonly NamedLink[]): LinkHit[] {
  const taken: Found[] = [];
  // The newest name of the same words comes first.
  const wanted = [...[...named].reverse().flatMap((link) => namedIn(line.text, link)), ...addresses(line.text), ...interfaces(line.text), ...files(line.text)];
  for (const found of wanted) {
    if (!taken.some((other) => overlaps(found, other))) taken.push(found);
  }
  return taken.toSorted((a, b) => a.start - b.start).map((found) => ({ ...found, line, text: line.text.slice(found.start, found.end) }));
}
