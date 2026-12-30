// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The search's words marked in the HTML of a message before it is put in the page (the list's search box:
// search.ts has the search itself): the text between the tags, with its entities read, and never a field, a
// script, a style or a mark already there.
import { present } from '../../../common/present';
import { tagEnd } from '../../../common/tag-end';
import { prSearchRanges, type MaybeSearch, type Search } from './search';

const NAMED_ENTITIES: ReadonlyMap<string, string> = new Map([
  ['amp', '&'],
  ['lt', '<'],
  ['gt', '>'],
  ['quot', '"'],
  ['apos', "'"],
  ['nbsp', '\u00a0'],
  ['copy', '\u00a9'],
  ['reg', '\u00ae'],
  ['trade', '\u2122'],
  ['hellip', '\u2026'],
  ['mdash', '\u2014'],
  ['ndash', '\u2013'],
  ['lsquo', '\u2018'],
  ['rsquo', '\u2019'],
  ['ldquo', '\u201c'],
  ['rdquo', '\u201d'],
  ['bull', '\u2022'],
  ['middot', '\u00b7'],
  ['laquo', '\u00ab'],
  ['raquo', '\u00bb'],
  ['times', '\u00d7'],
  ['larr', '\u2190'],
  ['rarr', '\u2192'],
]);

/** What stands for an entity this does not know: one character no search word can match. */
const OPAQUE = '\ue000';

/** The number of a numeric entity, `#38` or `#x26`. */
function entityCode(name: string): number {
  return name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
}

/** The character the entity `name` stands for; OPAQUE when it is not known. */
function entityText(name: string): string {
  if (name[0] !== '#') return NAMED_ENTITIES.get(name) ?? NAMED_ENTITIES.get(name.toLowerCase()) ?? OPAQUE;
  const code = entityCode(name);
  return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : OPAQUE;
}

/** A run of HTML text as units: a character, or an entity (read as its character, or as OPAQUE when it is not known). */
function textUnits(raw: string): Array<{ raw: string; text: string }> {
  const units: Array<{ raw: string; text: string }> = [];
  const unit = /&(#[xX][0-9a-fA-F]+|#\d+|[a-zA-Z][a-zA-Z0-9]*);|[\s\S]/g;
  for (let m = unit.exec(raw); m; m = unit.exec(raw)) {
    const name = m[1];
    units.push({ raw: m[0], text: name ? entityText(name) : m[0] });
  }
  return units;
}

/** The unit the character at `offset` is in, of units that start at `starts`: the last that does not start after it. */
function unitAt(starts: readonly number[], offset: number): number {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (present(starts[middle], 'unit start') > offset) high = middle - 1;
    else low = middle;
  }
  return low;
}

/**
 * A piece of the HTML between two tags, each found piece of its text in a mark:
 * the words are found in the text the entities stand for, and marked in the HTML
 * they are in.
 */
function markPieces(raw: string, search: Search): string {
  const units = textUnits(raw);
  const ranges = prSearchRanges(units.map((u) => u.text).join(''), search);
  if (!ranges.length) return raw;
  const starts: number[] = [];
  let width = 0;
  for (const u of units) {
    starts.push(width);
    width += u.text.length;
  }
  let out = '';
  let from = 0;
  for (const [start, end] of ranges) {
    const first = Math.max(unitAt(starts, start), from);
    const last = unitAt(starts, end - 1);
    out +=
      units
        .slice(from, first)
        .map((u) => u.raw)
        .join('') +
      `<mark class="pr-hit">${units
        .slice(first, last + 1)
        .map((u) => u.raw)
        .join('')}</mark>`;
    from = last + 1;
  }
  return (
    out +
    units
      .slice(from)
      .map((u) => u.raw)
      .join('')
  );
}

// --- The tags of a piece of HTML ---
// Read by hand, in linear time: a tag is "<" or "</", a name, then anything up to the first ">" outside quotes; a
// comment is "<!--" up to the next "-->". What never ends is no tag, and is text.

/** A tag, from `index` to `end`; a comment has no name. */
type Tag = { index: number; end: number; closing: boolean; name: string; attributes: string };

const TAG_START = /<(\/?)([a-z][a-z0-9-]*)/iy;

function tagAt(html: string, index: number, dead: Set<number>): Tag | null {
  TAG_START.lastIndex = index;
  const start = TAG_START.exec(html);
  if (!start) return null;
  const from = index + start[0].length;
  const close = tagEnd(html, from, dead);
  if (close < 0) return null;
  return { index, end: close + 1, closing: !!start[1], name: present(start[2], 'name of the tag').toLowerCase(), attributes: html.slice(from, close) };
}

/** The comment at `index`, when it is closed by the last "-->" of the text or one before it. */
function commentAt(html: string, index: number, lastClose: number): Tag | null {
  if (!html.startsWith('<!--', index) || lastClose < index + 4) return null;
  return { index, end: html.indexOf('-->', index + 4) + 3, closing: false, name: '', attributes: '' };
}

/** The tags and comments of `html`: the next one at or after a place, or null. */
function tagFinder(html: string): (from: number) => Tag | null {
  const dead = new Set<number>();
  const lastClose = html.lastIndexOf('-->');
  return (from) => {
    for (let at = html.indexOf('<', from); at >= 0; at = html.indexOf('<', at + 1)) {
      const tag = tagAt(html, at, dead) ?? commentAt(html, at, lastClose);
      if (tag) return tag;
    }
    return null;
  };
}

/** What is not markup inside these, up to their closing tag. */
const RAW_ENDS: ReadonlyMap<string, RegExp> = new Map([
  ['textarea', /<\/textarea\s*>/i],
  ['script', /<\/script\s*>/i],
  ['style', /<\/style\s*>/i],
]);

/** Opens or closes a mark: `marks` says of each open one whether it is one of the search's. */
function noteMark(marks: boolean[], { closing, attributes }: Tag): void {
  if (closing) marks.pop();
  else marks.push(/\bclass\s*=\s*"[^"]*\bpr-hit\b/i.test(attributes));
}

/**
 * The same marking as prMarkIn, on the HTML before it is put in the page:
 * GitHub's HTML of a message (made safe, as the browser serialises it), each
 * found piece of its text in <mark class="pr-hit">. Fields, scripts, styles,
 * and marks already there are left alone. Returns the HTML as it is when the
 * search has no words.
 */
export function prMarkInHtml(html: string, search: MaybeSearch): string {
  if (!html || !search || !search.terms.some((t) => t.kind === 'text' && t.lower)) return html;
  // The marks open now, and whether each is one of ours (its text is not marked again).
  const marks: boolean[] = [];
  const skipping = (): boolean => marks.some(Boolean);
  let out = '';
  let at = 0;
  const nextTag = tagFinder(html);
  const markText = (raw: string): string => (!raw || skipping() ? raw : markPieces(raw, search));
  for (let tag = nextTag(at); tag; tag = nextTag(at)) {
    out += markText(html.slice(at, tag.index)) + html.slice(tag.index, tag.end);
    at = tag.end;
    if (tag.name === 'mark') noteMark(marks, tag);
    const rawEnd = tag.closing ? undefined : RAW_ENDS.get(tag.name);
    if (rawEnd) {
      // Their content is not markup: copied as it is up to the closing tag.
      const close = rawEnd.exec(html.slice(at));
      const end = close ? at + close.index : html.length;
      out += html.slice(at, end);
      at = end;
    }
  }
  return out + markText(html.slice(at));
}
