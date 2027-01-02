// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// rich.ts — the text of notes, shapes and text boxes: paragraphs, each made of stretches with a look of their own. Here is
// what makes one, cleans it and reads it; markdown-in.ts and markdown-out.ts turn it from and into Markdown.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { color } from './colors';
import { flag, listOf, number, oneOf, record, string } from './fields';
import type { Check } from './fields';
import { LIMITS } from './limits';
import type { Marks, Paragraph, Rich, Run } from './types';

const DEEPEST = 4;
const MARKS = ['b', 'i', 'u', 's', 'code', 'link', 'color', 'hl', 'size'] as const;

/** An address that a text of the board may lead to. */
const isWebAddress = (value: unknown): value is string => typeof value === 'string' && value.length <= 2000 && /^(?:https?:\/\/|mailto:)[^\s]+$/i.test(value);

/** The marks that are on, always in the same order; undefined when none is. */
function marksOf(marks: Marks | undefined): Marks | undefined {
  const on = MARKS.flatMap((name) => (marks?.[name] === undefined ? [] : [[name, marks[name]] as const]));
  return on.length > 0 ? Object.fromEntries(on) : undefined;
}

const sameMarks = (a: Marks | undefined, b: Marks | undefined): boolean => MARKS.every((name) => a?.[name] === b?.[name]);

/** The stretches with no empty one, and those that look the same put together. */
function joined(runs: readonly Run[]): Run[] {
  const out: Run[] = [];
  for (const [text, given] of runs) {
    if (!text) continue;
    const marks = marksOf(given);
    const last = out.at(-1);
    if (last && sameMarks(last[1], marks)) out[out.length - 1] = marks ? [last[0] + text, marks] : [last[0] + text];
    else out.push(marks ? [text, marks] : [text]);
  }
  return out;
}

/** A paragraph as it is kept: only the fields that mean something for its kind. */
function paragraph({ kind, level, align, done, r }: Paragraph): Paragraph {
  const depth = kind === 'p' ? 0 : Math.min(DEEPEST, Math.max(0, Math.trunc(level ?? 0)));
  return { kind, ...(depth > 0 && { level: depth }), ...(align && align !== 'left' && { align }), ...(kind === 'task' && done && { done }), r: joined(r) };
}

const EMPTY: Rich = { p: [{ kind: 'p', r: [] }] };

/** A text as it is kept. One with nothing in it has one empty paragraph. */
function tidy(rich: Rich): Rich {
  return rich.p.length > 0 ? { p: rich.p.map(paragraph) } : EMPTY;
}

const wordsOf = ({ r }: Paragraph): string => r.map(([text]) => text).join('');
/** Only the words, a line for each paragraph. */
const plainText = (rich: Rich): string => rich.p.map(wordsOf).join('\n');
const isEmpty = (rich: Rich): boolean => rich.p.every((one) => !wordsOf(one).trim());

/** A text with no look, a paragraph for each line. */
const fromPlain = (text: string): Rich => tidy({ p: text.split(/\r\n?|\n/).map((line) => ({ kind: 'p', r: [[line]] })) });

/** The words in one line, cut at `most` characters. */
function oneLine(text: string, most: number): string {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > most ? `${line.slice(0, most - 1).trimEnd()}…` : line;
}

const link: Check = (value, at) => (isWebAddress(value) ? null : `${at} must be an http, https or mailto address`);
const marksCheck = record({}, { b: flag, i: flag, u: flag, s: flag, code: flag, link, color, hl: color, size: number(6, 400) });
const runCheck: Check = (value, at) => {
  if (!Array.isArray(value) || value.length < 1 || value.length > 2) return `${at} must be [text] or [text, marks]`;
  return string(LIMITS.text)(value[0], `${at}[0]`) ?? (value[1] === undefined ? null : marksCheck(value[1], `${at}[1]`));
};
const paragraphCheck = record({ kind: oneOf('p', 'ul', 'ol', 'task'), r: listOf(runCheck, 2000) }, { level: number(0, DEEPEST), align: oneOf('left', 'center', 'right', 'justify'), done: flag });
const shapeCheck = record({ p: listOf(paragraphCheck, LIMITS.paragraphs) });

/** Whether a value is a text of the board, and not too long. */
const richCheck: Check = (value, at) => {
  const wrong = shapeCheck(value, at);
  if (wrong) return wrong;
  return plainText(value as Rich).length > LIMITS.text ? `${at} must be at most ${LIMITS.text} characters` : null;
};

export { DEEPEST, EMPTY, fromPlain, isEmpty, isWebAddress, joined, oneLine, plainText, richCheck, sameMarks, tidy };
