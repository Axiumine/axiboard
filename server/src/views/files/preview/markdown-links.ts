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

/** Where the bracket opened at `at` closes, those inside it counted; -1 when it does not. */
function closing(line: string, at: number, [open, close]: readonly [string, string]): number {
  let depth = 0;
  for (let index = at; index < line.length; index += 1) {
    const char = line.charAt(index);
    if (char === '\\') index += 1;
    else if (char === open) depth += 1;
    else if (char === close && (depth -= 1) === 0) return index;
  }
  return -1;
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
function target(line: string, label: string, close: number, definitions: Definitions): Bracket | undefined {
  const after = line.charAt(close + 1);
  if (after === '(') {
    const end = closing(line, close + 1, ['(', ')']);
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
function bracketed(line: string, at: number, definitions: Definitions): { found: Found[]; end: number } | undefined {
  const picture = line.charAt(at) === '!';
  const open = at + Number(picture);
  const close = closing(line, open, ['[', ']']);
  if (close < 0) return undefined;
  const label = line.slice(open + 1, close);
  const to = target(line, label, close, definitions);
  if (!to) return undefined;
  const inner = picture ? [] : linksIn(label, definitions).map((one) => ({ ...one, start: one.start + open + 1, end: one.end + open + 1 }));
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

function at(line: string, index: number, definitions: Definitions): { found: Found[]; end: number } | undefined {
  const char = line.charAt(index);
  if (char === '`') return { found: [], end: pastCode(line, index) };
  if (char === '[' || (char === '!' && line.charAt(index + 1) === '[')) return bracketed(line, index, definitions);
  if (char !== '<' && char !== 'h') return undefined;
  const one = addressAt(line, index);
  return one ? { found: [one], end: one.end } : undefined;
}

export function linksIn(line: string, definitions: Definitions): Found[] {
  const found: Found[] = [];
  let index = 0;
  while (index < line.length) {
    const here = line.charAt(index) === '\\' ? undefined : at(line, index, definitions);
    if (here) found.push(...here.found);
    index = here ? here.end : index + 1 + Number(line.charAt(index) === '\\');
  }
  return [...found, ...htmlLinks(line)];
}
