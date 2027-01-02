// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// plain-text.ts — what a file written in Markdown says, without its marks: for the widgets that show how the project's own
// files begin (brief-text.ts, memory-text.ts). And a text of somebody else's on one line.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

const COMMENT = /<!--[\s\S]*?-->/g;
const FENCE = /^\s*(?:```|~~~)/;
/** A line that draws and says nothing: a rule, the second row of a table, what underlines a title. */
const DRAWN = /^[\s|:*_=-]*$/;
const LINK = /!?\[([^[\]]*)]\([^()]*\)/g;
const STRONG = /(\*\*|__|~~)(?=\S)(.+?)\1/g;
/** One star or one line under, around whole words: `snake_case` keeps its own. */
const SLANTED = /(^|[\s("'])([*_])(?=\S)([^*_]+)\2(?=$|[\s.,;:!?)"'])/g;
const HEADING = /^ {0,3}(#{1,6})\s/;
const ITEM = /^\s*(?:[-*+]|\d{1,3}[.)])\s/;
const BOX = /^\[[ xX]]\s/;
/** A cell of a table, or a quote: it goes on with no line before it. */
const APART = /^[|>]/;

/** An item without its sign, and its box. */
const itemText = (line: string): string => line.replace(ITEM, '').trimStart().replace(BOX, '');

/** The words of a line. */
function wordsOf(line: string): string {
  const text = line.trim().replace(/^>[\s>]*/, '');
  const cells = text.startsWith('|')
    ? text
        .split('|')
        .map((cell) => cell.trim())
        .filter(Boolean)
        .join(' · ')
    : text;
  return cells.replace(LINK, '$1').replace(STRONG, '$2').replace(SLANTED, '$1$3').replace(/`/g, '').replace(/\s+/g, ' ').trim();
}

/** `level` is of a heading; an `item` is one of a list. `raw` is the line as it was written. */
type TextBlock = { kind: 'heading' | 'item' | 'text'; level: number; text: string; raw: string };

function kindOf(line: string, level: number): TextBlock['kind'] {
  if (level) return 'heading';
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored at the start, and its run of spaces cannot match the sign or the digit after it
  return ITEM.test(line) ? 'item' : 'text';
}

/** What a line is by itself; null for one that says nothing. A line of a piece of code stays as it is. */
function blockOf(line: string, isCode: boolean): TextBlock | null {
  const raw = line.trim();
  if (isCode) return raw ? { kind: 'text', level: 0, text: line.trimEnd(), raw } : null;
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- one class repeated between both anchors: its time grows with the length alone
  if (DRAWN.test(line)) return null;
  const level = HEADING.exec(line)?.[1]?.length ?? 0;
  const text = wordsOf(level ? raw.slice(level).replace(/\s#+$/, '') : itemText(line));
  return text ? { kind: kindOf(line, level), level, text, raw } : null;
}

/** Whether it goes on with the paragraph, or the item, before it. */
const isMore = ({ kind, raw }: TextBlock, before: TextBlock): boolean => before.kind !== 'heading' && kind === 'text' && !APART.test(raw);

/**
 * Headings, items and paragraphs, in their order. The lines of a paragraph are put together, as whoever wrote it broke them
 * at a width of its own; those of a piece of code stay as they are. Comments, rules and empty lines are not there.
 */
function blocksOf(markdown: string): TextBlock[] {
  const blocks: TextBlock[] = [];
  let isCode = false;
  /** What the next line may go on with. */
  let before: TextBlock | null = null;
  for (const line of markdown.replace(COMMENT, '').split(/\r?\n/)) {
    const isFence = FENCE.test(line);
    if (isFence) isCode = !isCode;
    const block = isFence ? null : blockOf(line, isCode);
    if (block && before && isMore(block, before)) {
      before.text += ` ${block.text}`;
      continue;
    }
    if (block) blocks.push(block);
    before = isCode ? null : block;
  }
  return blocks;
}

/** A text no longer than `most`, cut after a whole word when it is. */
function cutTo(text: string, most: number): string {
  if (text.length <= most) return text;
  const start = text.slice(0, most - 1);
  const space = start.lastIndexOf(' ');
  // Never half of a letter that takes two.
  return `${(space > most / 2 ? start.slice(0, space) : start.replace(/[\uD800-\uDBFF]$/, '')).trimEnd()}…`;
}

/** What is not to be drawn: control characters, and those that hide or turn around the text beside them. */
const UNSEEN = /[\p{Cc}\u061C\u200B\u200E\u200F\u202A-\u202E\u2060-\u206F\uFEFF]+/gu;
const LONGEST_LINE = 200;

/** What a terminal obeys, whole: without its escape character the rest of one would be drawn as words. */
// eslint-disable-next-line no-control-regex, sonarjs/no-control-regex -- escape and bell are what it removes
const SEQUENCES = /\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|(?:\u001b\[|\u009b)[0-?]*[ -/]*[@-~]|\u001b[ -/]*[0-~]/g;

/** A text somebody else wrote, such as the title of an issue, on one line and no longer than a card can ever show. */
const oneLine = (text: string): string => cutTo(text.replace(SEQUENCES, '').replace(UNSEEN, ' ').replace(/\s+/g, ' ').trim(), LONGEST_LINE);

export type { TextBlock };
export { blocksOf, cutTo, itemText, oneLine };
