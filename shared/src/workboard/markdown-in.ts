// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// markdown-in.ts — a text of the board from Markdown, as agents write it and as it is pasted. Bold, italic, struck out and
// code, links, lists and boxes to tick have a look on the board; a heading becomes a bold paragraph, and what the board has
// nothing for (tables, blocks of code, pictures, HTML) stays as it was written.
//
// It reads the tokens of marked's lexer, which the caller has: this module needs no package.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { isWebAddress, tidy } from './rich';
import type { Marks, Paragraph, Rich, Run } from './types';

/** What is read of a token of marked. */
interface MarkdownToken {
  type: string;
  raw: string;
  text?: string;
  href?: string;
  ordered?: boolean;
  tokens?: readonly MarkdownToken[];
  items?: readonly MarkdownItem[];
}
interface MarkdownItem {
  task?: boolean;
  checked?: boolean | undefined;
  tokens?: readonly MarkdownToken[];
}

const LOOKS: Readonly<Record<string, Marks>> = { strong: { b: true }, em: { i: true }, del: { s: true } };

/** What a link puts on its words; null for an address the board does not lead to, which stays as it was written. */
const linkMarks = ({ type, href }: MarkdownToken): Marks | null => (type === 'link' && isWebAddress(href) ? { link: href } : null);

/** The words of a token that has no others in it; what the board has no look for is as it was written. */
function wordRun({ type, text, raw }: MarkdownToken, marks: Marks): Run {
  if (type === 'codespan') return [text ?? raw, { ...marks, code: true }];
  if (type === 'br') return ['\n', marks];
  return [type === 'text' || type === 'escape' ? (text ?? raw) : raw, marks];
}

function runsOf(token: MarkdownToken, marks: Marks): Run[] {
  const look = token.type === 'text' ? {} : (LOOKS[token.type] ?? linkMarks(token));
  return look && token.tokens ? token.tokens.flatMap((inner) => runsOf(inner, { ...marks, ...look })) : [wordRun(token, marks)];
}

/** A text without the line breaks it ends in. */
function unended(text: string): string {
  let end = text.length;
  while (text.charAt(end - 1) === '\n') end--;
  return text.slice(0, end);
}

/** A stretch with line breaks in it is as many paragraphs: a paragraph is one line. */
function linesOf(runs: readonly Run[]): Run[][] {
  const lines: Run[][] = [[]];
  for (const [text, marks] of runs) {
    for (const [index, piece] of text.split('\n').entries()) {
      if (index > 0) lines.push([]);
      lines.at(-1)?.push(marks ? [piece, marks] : [piece]);
    }
  }
  return lines;
}

type Kind = Pick<Paragraph, 'kind' | 'level' | 'done'>;
const PLAIN: Kind = { kind: 'p' };

function kindOf(item: MarkdownItem, isOrdered: boolean, level: number): Kind {
  if (item.task) return { kind: 'task', level, ...(item.checked && { done: true }) };
  return { kind: isOrdered ? 'ol' : 'ul', level };
}

function listParagraphs({ items = [], ordered = false }: MarkdownToken, level: number): Paragraph[] {
  return items.flatMap((item) => {
    const kind = kindOf(item, ordered, level);
    const made = (item.tokens ?? []).flatMap((token) => blockParagraphs(token, kind, level + 1));
    return made.length > 0 ? made : [{ ...kind, r: [] }];
  });
}

function blockParagraphs(token: MarkdownToken, kind: Kind, level: number): Paragraph[] {
  // Blank lines, and the box of a task, which its item says already.
  if (token.type === 'space' || token.type === 'checkbox') return [];
  if (token.type === 'list') return listParagraphs(token, level);
  const isText = token.type === 'paragraph' || token.type === 'text' || token.type === 'heading';
  const look: Marks = token.type === 'heading' ? { b: true } : {};
  const runs: Run[] = isText ? (token.tokens ?? [token]).flatMap((inner) => runsOf(inner, look)) : [[unended(token.raw)]];
  return linesOf(runs).map((r) => ({ ...kind, r }));
}

const fromTokens = (tokens: readonly MarkdownToken[]): Rich => tidy({ p: tokens.flatMap((token) => blockParagraphs(token, PLAIN, 0)) });

export type { MarkdownToken };
export { fromTokens };
