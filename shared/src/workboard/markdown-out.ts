// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// markdown-out.ts — a text of the board as Markdown, for agents and for the exports. What Markdown has no sign for
// (underlines, colours, sizes, alignment) is left out: who writes the text back from here loses it, and is told so.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { tidy } from './rich';
import type { Marks, Paragraph, Rich, Run } from './types';

type Sign = { kind: 'b' | 'i' | 's' } | { kind: 'link'; href: string };
/** A stretch with no blank at its ends, or the blanks alone: a sign next to a blank would not be read as one. */
type Piece = { text: string; marks: Marks | null };

const SIGNS = { b: '**', i: '*', s: '~~' } as const;
const openOf = (sign: Sign): string => (sign.kind === 'link' ? '[' : SIGNS[sign.kind]);
const addressOf = (href: string): string => href.replace(/[\\()]/g, String.raw`\$&`);
const closeOf = (sign: Sign): string => (sign.kind === 'link' ? `](${addressOf(sign.href)})` : SIGNS[sign.kind]);
const isOn = (sign: Sign, marks: Marks | null): boolean => marks !== null && (sign.kind === 'link' ? marks.link === sign.href : marks[sign.kind] === true);
const escaped = (text: string): string => text.replace(/[\\`*_~[\]<&]/g, String.raw`\$&`);

function signsOf(marks: Marks): Sign[] {
  const plain = (['b', 'i', 's'] as const).filter((kind) => marks[kind]).map((kind): Sign => ({ kind }));
  return marks.link ? [{ kind: 'link', href: marks.link }, ...plain] : plain;
}

function piecesOf([text, marks = {}]: Run): Piece[] {
  const middle = text.trim();
  const from = middle ? text.indexOf(middle) : text.length;
  const pieces: Piece[] = [
    { text: text.slice(0, from), marks: null },
    { text: middle, marks },
    { text: text.slice(from + middle.length), marks: null },
  ];
  return pieces.filter((piece) => piece.text !== '');
}

/** How far from `index` a sign goes on, over the blanks too. */
function reach(pieces: readonly Piece[], index: number, sign: Sign): number {
  let end = index;
  while (end < pieces.length && (pieces[end]?.marks === null || isOn(sign, pieces[end]?.marks ?? null))) end++;
  return end;
}

/** What closes the signs of `open` from `from` on, the last opened first; they are taken out of it. */
const closing = (open: Sign[], from: number): string => open.splice(from).toReversed().map(closeOf).join('');

/** The words of a paragraph. A sign stays open over the stretches that share it, and they close in the order they were opened. */
function wordsOf({ r }: Paragraph): string {
  const pieces = r.flatMap(piecesOf);
  const open: Sign[] = [];
  let out = '';
  for (const [index, piece] of pieces.entries()) {
    const ahead = piece.marks ?? pieces.slice(index + 1).find(({ marks }) => marks)?.marks ?? null;
    const firstOver = open.findIndex((sign) => !isOn(sign, ahead));
    if (firstOver !== -1) out += closing(open, firstOver);
    if (piece.marks) {
      // The one that goes on longest is opened first, as it is to be closed last.
      const fresh = signsOf(piece.marks)
        .filter((sign) => !open.some(({ kind }) => kind === sign.kind))
        .sort((a, b) => reach(pieces, index, b) - reach(pieces, index, a));
      open.push(...fresh);
      out += fresh.map(openOf).join('');
      out += piece.marks.code ? `\`${piece.text}\`` : escaped(piece.text);
    } else out += piece.text;
  }
  return out + closing(open, 0);
}

const BULLETS = { ul: '- ', ol: '1. ' } as const;
/** What at the start of a line would be read as a heading, a quote or a list. */
const startEscaped = (line: string): string => line.replace(/^(#|>|[-+=](?=\s|$|[-=]))/, String.raw`\$1`).replace(/^(\d+)([.)])(?=\s|$)/, String.raw`$1\$2`);

const boxOf = ({ done }: Paragraph): string => (done ? '- [x] ' : '- [ ] ');

function lineOf(one: Paragraph): string {
  const words = wordsOf(one);
  if (one.kind === 'p') return startEscaped(words);
  const sign = one.kind === 'task' ? boxOf(one) : BULLETS[one.kind];
  return '    '.repeat(one.level ?? 0) + sign + words;
}

function toMarkdown(rich: Rich): string {
  const { p } = tidy(rich);
  return p
    .map((one, index) => {
      const before = p[index - 1];
      if (!before) return lineOf(one);
      const isSameList = before.kind !== 'p' && one.kind !== 'p';
      return (isSameList ? '\n' : '\n\n') + lineOf(one);
    })
    .join('');
}

const LOST: readonly (keyof Marks)[] = ['u', 'color', 'hl', 'size'];
/** Whether writing this text back from its Markdown would lose some of its look. */
const losesLook = (rich: Rich): boolean => rich.p.some(({ align, r }) => align !== undefined || r.some(([, marks]) => LOST.some((name) => marks?.[name] !== undefined)));

export { losesLook, toMarkdown };
