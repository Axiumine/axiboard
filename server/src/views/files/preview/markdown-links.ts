// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The links of a line of Markdown: inline, by reference, bare addresses and pictures, and those written as HTML. A link
// inside a code span is none.
import { tokensOf } from './markup';

export interface DocLink {
  readonly text: string;
  readonly href: string;
  readonly picture: boolean;
}

interface Found extends DocLink {
  /** Where it is in the line. */
  readonly start: number;
  readonly end: number;
}

/** The reference definitions of the document: '[id]: address'. */
export type Definitions = ReadonlyMap<string, string>;

/** Where each '[' and '(' of a line closes, those inside it counted. Read once: a look from each would be the line again. */
function pairsOf(line: string): ReadonlyMap<number, number> {
  const pairs = new Map<number, number>();
  const squares: number[] = [];
  const rounds: number[] = [];
  for (let index = 0; index < line.length; index += 1) {
    const char = line.charAt(index);
    if (char === '\\') index += 1;
    else if (char === '[') squares.push(index);
    else if (char === '(') rounds.push(index);
    else if (char === ']' || char === ')') {
      const from = (char === ']' ? squares : rounds).pop();
      if (from !== undefined) pairs.set(from, index);
    }
  }
  return pairs;
}

/** How deep a link is looked for in the label of a link: a badge is one deep. */
const MOST_NESTED = 3;

/** The line being read, and what is known of it. */
interface Read {
  readonly line: string;
  readonly pairs: ReadonlyMap<number, number>;
  readonly definitions: Definitions;
  /** The labels it is inside. */
  readonly nested: number;
}

/** The address of '(…)': without its angle brackets or its title. */
export function destinationOf(inside: string): string {
  const trimmed = inside.trim();
  if (trimmed.startsWith('<')) return trimmed.slice(1, Math.max(1, trimmed.indexOf('>')));
  return trimmed.split(/\s/, 1).join('');
}

/** Past a code span that starts at `at`: as many backticks close it as open it. */
function pastCode(line: string, at: number): number {
  let ticks = at;
  while (line.charAt(ticks) === '`') ticks += 1;
  const fence = line.slice(at, ticks);
  const end = line.indexOf(fence, ticks);
  return end < 0 ? ticks : end + fence.length;
}

interface Bracket {
  readonly href: string;
  readonly end: number;
}

/** What the label that closes at `close` points at; undefined when it is no link. */
function target({ line, pairs, definitions }: Read, label: string, close: number): Bracket | undefined {
  const after = line.charAt(close + 1);
  if (after === '(') {
    const end = pairs.get(close + 1) ?? -1;
    return end < 0 ? undefined : { href: destinationOf(line.slice(close + 2, end)), end: end + 1 };
  }
  if (after === '[') {
    const end = line.indexOf(']', close + 2);
    const id = end < 0 ? '' : line.slice(close + 2, end) || label;
    const href = definitions.get(id.toLowerCase());
    return href === undefined ? undefined : { href, end: end + 1 };
  }
  const href = definitions.get(label.toLowerCase());
  return href === undefined ? undefined : { href, end: close + 1 };
}

/** A link or a picture in brackets at `at`, with those its label holds, as a badge does. */
function bracketed(read: Read, at: number): { found: Found[]; end: number } | undefined {
  const { line, pairs, definitions, nested } = read;
  const picture = line.charAt(at) === '!';
  const open = at + Number(picture);
  const close = pairs.get(open) ?? -1;
  if (close < 0) return undefined;
  const label = line.slice(open + 1, close);
  const to = target(read, label, close);
  if (!to) return undefined;
  const inner = picture || nested >= MOST_NESTED ? [] : linksWithin(label, definitions, nested + 1).map((one) => ({ ...one, start: one.start + open + 1, end: one.end + open + 1 }));
  const text = inner.length ? inner.map((one) => one.text).join(' ') : label;
  return { found: [{ text, href: to.href, picture, start: at, end: to.end }, ...inner], end: to.end };
}

const BARE = /^https?:\/\/[^\s<>()]+/;

/** '<http://…>' or an address written on its own. */
function addressAt(line: string, at: number): Found | undefined {
  const angled = line.charAt(at) === '<';
  if (!angled && at > 0 && !/[\s(]/.test(line.charAt(at - 1))) return undefined;
  const written = BARE.exec(line.slice(at + Number(angled)))?.[0];
  if (written === undefined) return undefined;
  let href = written;
  while (/[.,;:!?'"]/.test(href.slice(-1))) href = href.slice(0, -1);
  return { text: href, href, picture: false, start: at, end: at + href.length + Number(angled) * 2 };
}

/** The links written as HTML: '<a href>' and '<img src>'. */
function htmlLinks(line: string): Found[] {
  if (!/<(?:a|img)\s/i.test(line)) return [];
  return tokensOf(line).flatMap((token) => {
    const name = token.kind === 'open' ? token.name.toLowerCase() : '';
    if (token.kind !== 'open' || (name !== 'a' && name !== 'img')) return [];
    const picture = name === 'img';
    const href = token.attributes.get(picture ? 'src' : 'href');
    return href === undefined ? [] : [{ text: token.attributes.get('alt') ?? href, href, picture, start: 0, end: 0 }];
  });
}

function at(read: Read, index: number): { found: Found[]; end: number } | undefined {
  const { line } = read;
  const char = line.charAt(index);
  if (char === '`') return { found: [], end: pastCode(line, index) };
  if (char === '[' || (char === '!' && line.charAt(index + 1) === '[')) return bracketed(read, index);
  if (char !== '<' && char !== 'h') return undefined;
  const one = addressAt(line, index);
  return one ? { found: [one], end: one.end } : undefined;
}

function linksWithin(line: string, definitions: Definitions, nested: number): Found[] {
  const read = { line, pairs: pairsOf(line), definitions, nested };
  const found: Found[] = [];
  let index = 0;
  while (index < line.length) {
    const here = line.charAt(index) === '\\' ? undefined : at(read, index);
    if (here) found.push(...here.found);
    index = here ? here.end : index + 1 + Number(line.charAt(index) === '\\');
  }
  return [...found, ...htmlLinks(line)];
}

export const linksIn = (line: string, definitions: Definitions): Found[] => linksWithin(line, definitions, 0);
