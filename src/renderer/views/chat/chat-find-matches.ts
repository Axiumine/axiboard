// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where Find in the Chat (chat-find.ts) finds: the matches of the drawn text and
// of the folded blocks, row by row, which of them is next, and how they are
// marked.
import * as TextSearchLib from '../../../../shared/src/text-search';
import { rangesOfMatches } from '../../ui/find/text-node-ranges';
import type { TextNodeSpan } from '../../ui/find/text-node-ranges';
import type { FoldSegment } from './chat-find-folds';

export const MATCH_LIMIT = TextSearchLib.MATCH_LIMIT;

/** What the search leaves out of the page's text: controls, not what was said. */
const SKIP = 'script, style, [aria-hidden="true"], .chat-copy, .chat-btn, .chat-link, .chat-code-head, .chat-earlier, .chat-time, .chat-empty';

type DomMatch = { kind: 'dom'; range: Range; row: Element };
type HiddenMatch = { kind: 'hidden'; segment: FoldSegment; ordinal: number; row: Element; block: Element };
export type Match = DomMatch | HiddenMatch;

export interface Bounds {
  top: number;
  bottom: number;
}

/** Where something is drawn (nothing laid out, as in a test: at 0). */
export function rectOf(target: { getBoundingClientRect?: () => DOMRect }): Bounds & { height: number } {
  const rect = typeof target.getBoundingClientRect === 'function' ? target.getBoundingClientRect() : null;
  return rect ? { top: rect.top, bottom: rect.bottom, height: rect.height } : { top: 0, bottom: 0, height: 0 };
}

/** By its nodeType: the detached sidebar's window has classes of its own. */
const isElementNode = (node: Node): node is Element => node.nodeType === 1;

/** One row being read: the text gathered since the last folded block, and the matches of all rows. */
interface RowSearch {
  row: Element;
  regex: RegExp;
  folds: ReadonlyMap<string, FoldSegment[]>;
  out: Match[];
  nodes: TextNodeSpan[];
  text: string;
}

/** The matches of the text gathered so far. */
function flush(search: RowSearch): void {
  const { nodes, text, out, row, regex } = search;
  if (text && out.length < MATCH_LIMIT) {
    for (const { range } of rangesOfMatches(nodes, TextSearchLib.findAllMatches(text, regex, null, MATCH_LIMIT - out.length))) {
      out.push({ kind: 'dom', range, row });
    }
  }
  search.nodes = [];
  search.text = '';
}

/** A folded block's text, after its head. */
function addHidden(search: RowSearch, block: Element): void {
  const id = block.getAttribute('data-find-block');
  if (!id || block.getAttribute('data-find-open') === 'true') return;
  flush(search);
  const { out, row, regex } = search;
  for (const segment of search.folds.get(id) || []) {
    const found = TextSearchLib.findAllMatches(segment.text, regex, null, MATCH_LIMIT - out.length).length;
    for (let ordinal = 0; ordinal < found; ordinal++) out.push({ kind: 'hidden', segment, ordinal, row, block });
  }
}

function visit(search: RowSearch, el: Element): void {
  if (el.matches(SKIP)) return;
  for (const child of Array.from(el.childNodes)) {
    if (child.nodeType === 3) {
      search.nodes.push({ node: child, start: search.text.length });
      search.text += child.nodeValue || '';
    } else if (isElementNode(child)) {
      visit(search, child);
    }
  }
  addHidden(search, el);
}

/** Every match, in the order of the page: the text drawn, and a folded block's text after its head. */
export function collectMatches(column: Element, regex: RegExp, folds: ReadonlyMap<string, FoldSegment[]>): Match[] {
  const out: Match[] = [];
  for (const row of Array.from(column.children)) {
    const search: RowSearch = { row, regex, folds, out, nodes: [], text: '' };
    visit(search, row);
    flush(search);
    if (out.length >= MATCH_LIMIT) break;
  }
  return out;
}

/** Where a match is on screen (a folded one: where its block ends). */
function topOf(match: Match): number {
  return match.kind === 'dom' ? rectOf(match.range).top : rectOf(match.block).bottom;
}

/** The first match in sight (in the page, not folded): typing does not open blocks. */
export function firstInSight(matches: readonly Match[], { top, bottom }: Bounds): number {
  return matches.findIndex((m) => m.kind === 'dom' && topOf(m) >= top && topOf(m) <= bottom);
}

/** Where a step goes with no current match: the first below the top of the view, or the last above its bottom. */
export function stepFromView(matches: readonly Match[], direction: 1 | -1, { top, bottom }: Bounds): number {
  if (direction > 0)
    return Math.max(
      matches.findIndex((m) => topOf(m) >= top),
      0,
    );
  const above = matches.findLastIndex((m) => topOf(m) <= bottom);
  return above < 0 ? matches.length - 1 : above;
}

/** The matches of one row. */
export function inRow(matches: readonly Match[], row: Element): number[] {
  return matches.flatMap((m, i) => (m.row === row ? [i] : []));
}

/** The drawn matches inside an element. */
export function insideOf(matches: readonly Match[], target: Element): number[] {
  return matches.flatMap((m, i) => (m.kind === 'dom' && target.contains(m.range.startContainer) ? [i] : []));
}

interface HighlightLike {
  add(range: Range): void;
}
export type HighlightPage = {
  CSS?: { highlights?: { set(name: string, highlight: HighlightLike): void; delete(name: string): void } };
  Highlight?: new (...ranges: Range[]) => HighlightLike;
};

/** Marks the drawn matches, and the current one. */
export function paintMatches(page: HighlightPage, matches: readonly Match[], current: Match | undefined): void {
  const registry = page.CSS?.highlights;
  if (!registry || !page.Highlight) return;
  const ranges = matches.flatMap((m) => (m.kind === 'dom' ? [m.range] : []));
  if (ranges.length) registry.set('chat-find', new page.Highlight(...ranges));
  else registry.delete('chat-find');
  if (current?.kind === 'dom') registry.set('chat-find-active', new page.Highlight(current.range));
  else registry.delete('chat-find-active');
}

export function unpaintMatches(page: HighlightPage): void {
  page.CSS?.highlights?.delete('chat-find');
  page.CSS?.highlights?.delete('chat-find-active');
}
