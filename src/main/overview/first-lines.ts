// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The first lines of what an agent wrote, as plain text for a card: without the marks of markdown, of a page or of a
// terminal, and with its secrets masked.
import { stripVTControlCharacters } from 'node:util';
import { redactProse } from '../activity/redact';

const MAX_LINES = 5;
const MAX_CHARS = 600;
/** What is read of a long message: enough for the cut, and short for the rules below. */
const READ_CHARS = 4000;

const CONTROLS = /[^\P{Cc}\n]/gu;
/** A line that draws and says nothing: the fence of a piece of code, a rule, the second row of a table. */
const DRAWN = /^(?:```|~~~|[-*_=|:\s]{3,}$)/;
const COMMENT = /<!--[\s\S]*?(?:-->|$)/g;
/** The tag of a page, or the ones a CLI puts around what it adds: a name in angle brackets with no space before it. */
const TAG = /<\/?[a-z][\w-]*(?=[\s/>])[^<>\n]*>/gi;
const LINK = /!?\[([^[\]\n]*)]\([^()\n]*\)/g;
const EMPHASIS = /\*{1,3}([^*\n]+)\*{1,3}|~~([^~\n]+)~~/g;
const QUOTE = /^[> ]+/;
const HEADING = /^#{1,6} /;
const BULLET = /^[-*+] /;
const TODO_BOX = /^• \[[ xX]] /;
/** What is left of a line that had no words. */
const NO_WORDS: ReadonlySet<string> = new Set(['', '•', '-', '#']);

const onOneLine = (line: string): string => line.replaceAll(/\s+/g, ' ').trim();

function plainLine(line: string): string {
  const text = onOneLine(line);
  const cells = text.startsWith('|')
    ? text
        .split('|')
        .map((cell) => cell.trim())
        .filter(Boolean)
        .join(' · ')
    : text;
  return cells.replace(QUOTE, '').replace(HEADING, '').replace(BULLET, '• ').replace(TODO_BOX, '• ');
}

/** Five lines at most, '' when there are no words. */
export function firstLines(text: string): string {
  const plain = stripVTControlCharacters(text.slice(0, READ_CHARS)).replace(CONTROLS, ' ');
  // The secrets first, while the marks still say which words are code; and again, as a mark may have hidden one.
  const words = redactProse(redactProse(plain).replace(COMMENT, ' ').replace(TAG, ' ').replace(LINK, '$1').replace(EMPHASIS, '$1$2'));
  const lines = words
    .split('\n')
    .filter((line) => !DRAWN.test(line.trim()))
    .map((line) => plainLine(line.replaceAll('`', '')))
    .filter((line) => !NO_WORDS.has(line));
  const first = lines.slice(0, MAX_LINES).join('\n');
  return first.length > MAX_CHARS
    ? `${Array.from(first)
        .slice(0, MAX_CHARS - 1)
        .join('')
        .trimEnd()}…`
    : first;
}
