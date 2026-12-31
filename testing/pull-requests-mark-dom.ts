// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// prMarkIn: the search's words marked in a page's DOM, the way the Pull
// Requests view marked GitHub's HTML after painting it. The view now marks the
// HTML string before it is set (search-mark-html.ts, prMarkInHtml); this DOM version is
// the reference the tests compare it with (search.golden, search-mark-html).
import { prSearchRanges } from '../src/renderer/views/pull-requests/search';
import type { MaybeSearch } from '../src/renderer/views/pull-requests/search';
import { unchecked } from './stand-in';

/** A list of elements, not one (an element has no length). */
const isList = (roots: Element | ArrayLike<Element>): roots is ArrayLike<Element> => 'length' in roots && typeof roots.length === 'number';

/** A text node of the walker, which the page's window made (so no `instanceof` of this one's). */
const textOf = (node: Node): Text => unchecked<Text>(node);

/** `roots` as a list, whether there are none, one or several. */
function elementsOf(roots: Element | ArrayLike<Element> | null | undefined): Element[] {
  if (!roots) return [];
  return isList(roots) ? Array.from(roots) : [roots];
}

/** The text nodes under `root` that hold what the search looks for, outside fields, scripts and marks. */
function textsToMark(doc: Document, root: Element, search: MaybeSearch): Text[] {
  const walker = doc.createTreeWalker(root, 4 /* NodeFilter.SHOW_TEXT */);
  const nodes: Text[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (!parent || parent.closest('mark.pr-hit, textarea, input, script, style')) continue;
    if (prSearchRanges(node.nodeValue, search).length) nodes.push(textOf(node));
  }
  return nodes;
}

/** Puts each found piece of a text node in a <mark>; returns how many. */
function markText(doc: Document, node: Text, search: MaybeSearch): number {
  const text = node.data;
  const fragment = doc.createDocumentFragment();
  let at = 0;
  let count = 0;
  for (const [start, end] of prSearchRanges(text, search)) {
    if (start > at) fragment.appendChild(doc.createTextNode(text.slice(at, start)));
    const mark = doc.createElement('mark');
    mark.className = 'pr-hit';
    mark.textContent = text.slice(start, end);
    fragment.appendChild(mark);
    at = end;
    count++;
  }
  if (at < text.length) fragment.appendChild(doc.createTextNode(text.slice(at)));
  node.parentNode?.replaceChild(fragment, node);
  return count;
}

/**
 * Mark the search's words in the text under `roots` (GitHub's HTML of a
 * message, already in the page): each found piece goes in a <mark>. Fields,
 * code blocks' own markup and marks already there are left alone. Returns how
 * many pieces were marked.
 */
export function prMarkIn(roots: Element | ArrayLike<Element> | null | undefined, search: MaybeSearch): number {
  let count = 0;
  for (const root of elementsOf(roots)) {
    const doc = root.ownerDocument;
    if (typeof doc.createTreeWalker !== 'function') continue;
    for (const node of textsToMark(doc, root, search)) count += markText(doc, node, search);
  }
  return count;
}
