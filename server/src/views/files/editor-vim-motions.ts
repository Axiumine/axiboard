// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where a Vim motion takes the cursor, and the lines it works on when an operator takes them whole.
import { leadingBlanks } from '@axiboard/shared/editor-text';
import { offsetOf, positionOf } from './editor-lines';

export interface Motion {
  readonly to: number;
  /** An operator takes whole lines. */
  readonly lines?: boolean;
  /** An operator takes the character at `to` too. */
  readonly inclusive?: boolean;
}

interface At {
  readonly text: string;
  readonly at: number;
  /** How many times; 0 when none was typed. */
  readonly count: number;
}

const times = ({ count }: At): number => count || 1;

export const lineStart = (text: string, at: number): number => text.lastIndexOf('\n', at - 1) + 1;

export function lineEnd(text: string, at: number): number {
  const end = text.indexOf('\n', at);
  return end < 0 ? text.length : end;
}

/** The line's first character that is no blank. */
export function firstWritten(text: string, at: number): number {
  const start = lineStart(text, at);
  return start + leadingBlanks(text.slice(start, lineEnd(text, at))).length;
}

const toLine = (text: string, line: number, column: number): number => {
  const lines = text.split('\n');
  return offsetOf(lines, Math.max(0, Math.min(line, lines.length - 1)), column);
};

const vertical = (from: At, direction: 1 | -1): Motion => {
  const { line, column } = positionOf(from.text, from.at);
  return { to: toLine(from.text, line + direction * times(from), column), lines: true };
};

const SPACE = /\s/;
const WORD = /[\p{L}\p{N}_]/u;

/** 0 for a blank, 1 for a word's character, 2 for any other. */
function kind(text: string, at: number): number {
  const char = text.charAt(at);
  if (SPACE.test(char)) return 0;
  return WORD.test(char) ? 1 : 2;
}

function nextWord(text: string, at: number): number {
  let next = at;
  const first = kind(text, next);
  while (first !== 0 && next < text.length && kind(text, next) === first) next += 1;
  while (next < text.length && kind(text, next) === 0) next += 1;
  return next;
}

function backWord(text: string, at: number): number {
  let next = at - 1;
  while (next > 0 && kind(text, next) === 0) next -= 1;
  const first = kind(text, next);
  while (next > 0 && kind(text, next - 1) === first) next -= 1;
  return Math.max(0, next);
}

function wordEndAfter(text: string, at: number): number {
  let next = at + 1;
  while (next < text.length && kind(text, next) === 0) next += 1;
  const first = kind(text, next);
  while (next + 1 < text.length && kind(text, next + 1) === first) next += 1;
  return Math.min(next, text.length);
}

const repeat = (from: At, step: (text: string, at: number) => number): number => {
  let next = from.at;
  for (let n = 0; n < times(from); n += 1) next = step(from.text, next);
  return next;
};

const MOTIONS: ReadonlyMap<string, (from: At) => Motion> = new Map<string, (from: At) => Motion>([
  ['h', (from) => ({ to: Math.max(lineStart(from.text, from.at), from.at - times(from)) })],
  ['l', (from) => ({ to: Math.min(lineEnd(from.text, from.at), from.at + times(from)) })],
  ['j', (from) => vertical(from, 1)],
  ['k', (from) => vertical(from, -1)],
  ['w', (from) => ({ to: repeat(from, nextWord) })],
  ['b', (from) => ({ to: repeat(from, backWord) })],
  ['e', (from) => ({ to: repeat(from, wordEndAfter), inclusive: true })],
  ['0', ({ text, at }) => ({ to: lineStart(text, at) })],
  ['^', ({ text, at }) => ({ to: firstWritten(text, at) })],
  ['$', ({ text, at }) => ({ to: lineEnd(text, at) })],
  ['G', ({ text, count }) => ({ to: firstWritten(text, toLine(text, count ? count - 1 : text.length, 0)), lines: true })],
  ['gg', ({ text, count }) => ({ to: firstWritten(text, toLine(text, count ? count - 1 : 0, 0)), lines: true })],
]);

const ALIASES: Readonly<Record<string, string>> = { left: 'h', right: 'l', up: 'k', down: 'j', backspace: 'h', home: '0', end: '$' };

/** The motion a key names, or null when it is none. */
export function motionOf(key: string, from: At): Motion | null {
  return MOTIONS.get(ALIASES[key] ?? key)?.(from) ?? null;
}
