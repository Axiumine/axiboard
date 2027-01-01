// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A Markdown document cut into the parts its preview draws: one from each heading to the next, and each picture that
// stands on its own line; and where its anchors and links lead.
import { headingSlugs } from '@axiboard/shared/markdown-links';
import { destinationOf, linksIn, type Definitions, type DocLink } from './markdown-links';

export type Part = { readonly id: string; readonly kind: 'text'; readonly source: string } | { readonly id: string; readonly kind: 'picture'; readonly alt: string; readonly href: string };

export interface MarkdownDoc {
  readonly parts: readonly Part[];
  /** The part each anchor of the document names, by its id. */
  readonly anchors: ReadonlyMap<string, string>;
  readonly links: readonly DocLink[];
}

interface Line {
  readonly text: string;
  /** Inside a fenced block of code, its fences too: nothing there is a heading or a link. */
  readonly code: boolean;
}

const FENCE = /^ {0,3}(`{3}|~{3})/;

function linesOf(source: string): Line[] {
  let fence = '';
  return source.split(/\r?\n/).map((text) => {
    const mark = FENCE.exec(text)?.[1] ?? '';
    const code = fence !== '' || mark !== '';
    if (fence === '') fence = mark;
    else if (mark === fence) fence = '';
    return { text, code };
  });
}

/** '[id]: address', no footnote. */
function definitionOf({ text, code }: Line): [string, string] | null {
  const trimmed = text.trimStart();
  const end = trimmed.indexOf(']:');
  if (code || text.length - trimmed.length > 3 || !trimmed.startsWith('[') || end < 2 || trimmed.startsWith('[^')) return null;
  return [trimmed.slice(1, end).toLowerCase(), destinationOf(trimmed.slice(end + 2))];
}

const ATX = /^ {0,3}#{1,6}(?:\s|$)/;
const SETEXT = /^ {0,3}(?:=+|-+)\s*$/;

/** The text of the heading that starts at this line, or null: '# x', or a line underlined by the next. */
function headingAt(lines: readonly Line[], at: number): string | null {
  const line = lines[at];
  if (!line || line.code) return null;
  if (ATX.test(line.text))
    return line.text
      .replace(/^ {0,3}#{1,6}/, '')
      .replace(/(?:^|\s)#+\s*$/, '')
      .trim();
  const under = lines[at + 1];
  if (!under || under.code || !SETEXT.test(under.text)) return null;
  const words = line.text.trim();
  return words === '' || /^(?:[-*+>|]|\d+\.)/.test(words) ? null : words;
}

/** A word without the underscores at its two ends: marks of emphasis, not of the name. */
function withoutUnderscores(word: string): string {
  let from = 0;
  let to = word.length;
  while (word.charAt(from) === '_') from += 1;
  while (to > from && word.charAt(to - 1) === '_') to -= 1;
  return word.slice(from, to);
}

/** A heading as it reads, without its marks: what GitHub makes its anchor of. */
function plainHeading(text: string, definitions: Definitions): string {
  let out = '';
  let done = 0;
  for (const link of linksIn(text, definitions)) {
    // A link inside another one's label is in it already.
    if (link.start < done || link.end === 0) continue;
    out += text.slice(done, link.start) + link.text;
    done = link.end;
  }
  return (out + text.slice(done)).replace(/[*`~]/g, '').split(/(\s)/).map(withoutUnderscores).join('');
}

/** The picture a line holds and nothing else, or null. */
function pictureOf(line: Line, definitions: Definitions): DocLink | null {
  const text = line.text.trim();
  if (line.code || !text.startsWith('![')) return null;
  const [first] = linksIn(text, definitions);
  return first?.picture && first.end === text.length ? first : null;
}

interface Cut {
  readonly parts: Part[];
  /** The headings, each with the part it starts. */
  readonly headings: { text: string; part: string }[];
}

function cut(lines: readonly Line[], definitions: Definitions, defined: string): Cut {
  const parts: Part[] = [];
  const headings: Cut['headings'] = [];
  let open: string[] = [];
  const idNow = (): string => `md:${parts.length}`;
  const close = (): void => {
    // The definitions go with each part: a reference link works in all of them.
    if (open.some((text) => text.trim() !== '')) parts.push({ id: idNow(), kind: 'text', source: [...open, defined].join('\n') });
    open = [];
  };
  for (const [at, line] of lines.entries()) {
    const heading = headingAt(lines, at);
    if (heading !== null) {
      close();
      headings.push({ text: plainHeading(heading, definitions), part: idNow() });
    }
    const picture = pictureOf(line, definitions);
    if (!picture) {
      open.push(line.text);
      continue;
    }
    close();
    parts.push({ id: idNow(), kind: 'picture', alt: picture.text, href: picture.href });
  }
  close();
  return { parts, headings };
}

const NAMED = /\b(?:id|name)="([^"]+)"/g;

function anchorsOf({ parts, headings }: Cut): Map<string, string> {
  const anchors = new Map<string, string>();
  // One written in the file as HTML comes after a heading's of the same name.
  for (const part of parts) {
    for (const found of (part.kind === 'text' ? part.source : '').matchAll(NAMED)) anchors.set(String(found[1]), part.id);
  }
  for (const [at, slug] of headingSlugs(headings.map(({ text }) => text)).entries()) anchors.set(slug, String(headings[at]?.part));
  return anchors;
}

export function readMarkdown(source: string): MarkdownDoc {
  const lines = linesOf(source);
  const definitions = new Map(lines.map(definitionOf).filter((found) => found !== null));
  const defined = lines.filter((line) => definitionOf(line) !== null).map(({ text }) => text);
  const made = cut(lines, definitions, ['', ...defined].join('\n'));
  const links = lines.filter((line) => !line.code && definitionOf(line) === null).flatMap((line) => linksIn(line.text, definitions));
  const unique = new Map(links.map(({ text, href, picture }) => [`${href}\n${text}`, { text, href, picture }]));
  return { parts: made.parts, anchors: anchorsOf(made), links: [...unique.values()] };
}
