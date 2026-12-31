// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Links in a Markdown file, read the same way by the desktop's preview and the
// phone's: what an address points at, and the anchors GitHub gives headings.
import { textOf } from './text-of';

// One end of the lines a fragment names: a line, or a line and a column.
const POSITION = /^(?:\d+|\d+C\d+)$/i;
// "README.md:12" reads like a scheme and is a path with a line.
const PATH_AND_LINE = /^[^:/\\]+:(?:\d+|\d+[-:]\d+)(?:#|$)/;

type MarkdownLink = { kind: 'anchor'; anchor: string } | { kind: 'file'; path: string; anchor: string } | { kind: 'external'; url: string } | { kind: 'none' };

function decode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** Whether a fragment names the lines a path may point at: "#L12", "#L12-L30", "#L12C3". */
function namesLines(fragment: string): boolean {
  if (!/^#L/i.test(fragment)) return false;
  const [from = '', to, ...more] = fragment.slice(2).split('-');
  return !more.length && POSITION.test(from) && (to === undefined || POSITION.test(to.replace(/^L/i, '')));
}

/** A link to a file or folder of the computer, by its path and what follows a "#". */
function fileLink(url: string): MarkdownLink {
  const hash = url.indexOf('#');
  const fragment = hash < 0 ? '' : url.slice(hash);
  const lines = namesLines(fragment) ? fragment : '';
  const path = decode(hash < 0 ? url : url.slice(0, hash)) + lines;
  return { kind: 'file', path, anchor: lines ? '' : decode(fragment.slice(1)) };
}

/** A file: address, which names a file of this computer or nothing. */
function fileAddress(url: string): MarkdownLink {
  const [, local] = /^file:\/\/(?:localhost)?(\/.*)$/i.exec(url) || [];
  // "file:///C:/x" is "C:/x".
  return local ? fileLink(local.replace(/^\/(?=[a-z]:[/\\])/i, '')) : { kind: 'none' };
}

/**
 * What a link's address points at:
 *   { kind: 'anchor', anchor }       a section of this file ("#setup")
 *   { kind: 'file', path, anchor }   a file or folder on the computer; `path` is
 *                                    decoded and keeps a line it names ("a.js:12",
 *                                    "a.js#L12"), `anchor` is the section ("a.md#setup")
 *   { kind: 'external', url }        any other scheme: web, mail
 *   { kind: 'none' }                 nothing to open
 */
function parseMarkdownLink(href: string | null | undefined): MarkdownLink {
  const url = textOf(href || '').trim();
  if (!url) return { kind: 'none' };
  if (url.startsWith('#')) return { kind: 'anchor', anchor: decode(url.slice(1)) };
  if (url.startsWith('//')) return { kind: 'external', url };
  if (/^file:/i.test(url)) return fileAddress(url);
  if (/^[a-z][a-z0-9+.-]+:/i.test(url) && !PATH_AND_LINE.test(url)) return { kind: 'external', url };
  return fileLink(url);
}

/** A heading's anchor as GitHub writes it: "2. Set it up!" is "2-set-it-up". */
function headingSlug(text: string): string {
  return textOf(text || '')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '')
    .replace(/ /g, '-');
}

/** The anchors of a file's headings, in order; a repeated one ends in -1, -2… */
function headingSlugs(texts: readonly string[] | null | undefined): string[] {
  const taken = new Set<string>();
  return (texts || []).map((text) => {
    const base = headingSlug(text);
    let slug = base;
    let repeat = 0;
    while (taken.has(slug)) {
      repeat += 1;
      slug = `${base}-${repeat}`;
    }
    taken.add(slug);
    return slug;
  });
}

export type { MarkdownLink };
export { parseMarkdownLink, headingSlug, headingSlugs };
