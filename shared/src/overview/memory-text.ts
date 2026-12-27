// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// memory-text.ts — the latest entries of a project's memory.md. Agents write it, in a form of their own: an entry is a
// heading with what is under it, dated in the heading or in what it holds. One that was marked as superseded is left out,
// and so is a line of a list.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { blocksOf, cutTo, itemText, type TextBlock } from './plain-text';
import type { MemoryEntry } from './sources-files';

const MOST_LETTERS = 300;

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const NAMES = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';
const NUMBERS = /\b(20\d\d)[-/.](\d{1,2})[-/.](\d{1,2})\b/;
const DAY_FIRST = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+${NAMES},?\\s+(20\\d\\d)\\b`, 'i');
const MONTH_FIRST = new RegExp(`\\b${NAMES}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(20\\d\\d)\\b`, 'i');

const dayNumber = (year: string | undefined, month: number, day: string | undefined): number => Number(year) * 10_000 + month * 100 + Number(day);
const monthOf = (name = ''): number => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;

/** The day a text names, as a number that grows with it; 0 when it names none. A date of numbers alone has the year first: else nobody can tell the day from the month. */
function dayIn(text: string): number {
  const numbers = NUMBERS.exec(text);
  if (numbers) return dayNumber(numbers[1], Number(numbers[2]), numbers[3]);
  const dayFirst = DAY_FIRST.exec(text);
  if (dayFirst) return dayNumber(dayFirst[3], monthOf(dayFirst[2]), dayFirst[1]);
  const monthFirst = MONTH_FIRST.exec(text);
  return monthFirst ? dayNumber(monthFirst[3], monthOf(monthFirst[1]), monthFirst[2]) : 0;
}

/** The mark itself: struck through, or the word at the start, after a date or a sign, or in brackets. Not a sentence with the word in it. */
const MARKED = /(?:^|[([:—–-]\s?)superseded\b/i;
const SIGNS = /^[\s>#]+/;
const WORD = /[\p{L}\p{N}]/u;

function isSuperseded({ raw }: TextBlock): boolean {
  const text = itemText(raw.replace(SIGNS, ''));
  const end = text.lastIndexOf('~~');
  const isStruck = end > 0 && text.startsWith('~~') && !WORD.test(text.slice(end));
  return isStruck || MARKED.test(text.replace(/[*_~]+/g, '').replace(/\s+/g, ' '));
}

type Entry = { title: string; day: number; blocks: TextBlock[]; isOut: boolean };

/** The headings over the one that is read, the outermost first. */
type Over = { level: number; day: number; isOut: boolean };

/** A heading that only holds others is no entry; nor is the title of the file, with what it says of it. */
function isGroup({ day, blocks }: Entry, isFirst: boolean): boolean {
  return !blocks.length || (isFirst && !day && !blocks.some(({ text }) => dayIn(text)));
}

/** The entry of a heading, and the headings over the next one. What one says of its date, and that it is superseded, holds for those inside it. */
function entryOf(block: TextBlock, over: readonly Over[]): { entry: Entry; over: Over[] } {
  const outside = over.filter(({ level }) => level < block.level);
  const parent = outside.at(-1) ?? { day: 0, isOut: false };
  const own = { day: dayIn(block.text) || parent.day, isOut: isSuperseded(block) || parent.isOut };
  return { entry: { title: block.text, blocks: [], ...own }, over: [...outside, { level: block.level, ...own }] };
}

/** Each heading with what is under it, up to the next one. What is before the first says what the file is. */
function sectionsOf(blocks: readonly TextBlock[]): Entry[] {
  const entries: Entry[] = [];
  let over: Over[] = [];
  for (const block of blocks) {
    const last = entries.at(-1);
    if (block.kind !== 'heading') {
      last?.blocks.push(block);
      continue;
    }
    const isInside = block.level > (over.at(-1)?.level ?? 0);
    if (last && isInside && isGroup(last, entries.length === 1)) entries.pop();
    const next = entryOf(block, over);
    entries.push(next.entry);
    over = next.over;
  }
  return entries;
}

/** In a file without headings each paragraph, or line of a list, is an entry. */
function entriesOf(blocks: readonly TextBlock[]): Entry[] {
  if (blocks.some(({ kind }) => kind === 'heading')) return sectionsOf(blocks);
  return blocks.map((block) => ({ title: block.text, day: dayIn(block.text), blocks: [], isOut: isSuperseded(block) }));
}

/** The entry with what to show of it, null for one that is superseded. The day of a heading without one is the latest under it, and that line is the one to show. */
function readable({ title, day, blocks, isOut }: Entry): (MemoryEntry & { day: number }) | null {
  const left = blocks.filter((block) => !isSuperseded(block));
  const isMarked = blocks.some((block) => block.kind === 'text' && isSuperseded(block)) || (blocks.length > 0 && !left.length);
  if (isOut || isMarked) return null;
  const latest = Math.max(0, ...left.map(({ text }) => dayIn(text)));
  const shown = day || !latest ? left[0] : left.find(({ text }) => dayIn(text) === latest);
  return { title: cutTo(title, MOST_LETTERS), text: cutTo(shown?.text ?? '', MOST_LETTERS), day: day || latest };
}

/** Whether what is new goes at the top of the file: most of the days go back from one entry to the next. */
function growsAtTop(entries: readonly { day: number }[]): boolean {
  let steps = 0;
  let before: number | undefined;
  for (const { day } of entries.filter((entry) => entry.day)) {
    if (before !== undefined) steps += Math.sign(day - before);
    before = day;
  }
  return steps < 0;
}

/** The latest `most` entries, latest first; those without a day come after. With no day in it at all, a file grows at its end. */
function memoryEntries(markdown: string, most: number): MemoryEntry[] {
  const entries = entriesOf(blocksOf(markdown))
    .map(readable)
    .filter((entry) => entry !== null);
  if (!growsAtTop(entries)) entries.reverse();
  // The sort keeps the order of those of one day.
  entries.sort((a, b) => b.day - a.day);
  return entries.slice(0, most).map(({ title, text }) => ({ title, text }));
}

export { memoryEntries };
