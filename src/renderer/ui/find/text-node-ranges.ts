// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The find bars that search rendered text (the editor's preview, the chat, the
// message viewer) read the text nodes under a root, join their text and look
// for matches in the joined text. This turns those matches back into DOM
// ranges, so each bar can mark them with the CSS Custom Highlight API.

/** A text node, and where its text starts in the text of all the nodes joined. */
interface TextNodeSpan { node: Node; start: number }

/** A match of the joined text, with the DOM range it covers. */
interface RangedMatch { from: number; to: number; range: Range }

/**
 * The DOM range of each of `matches` (offsets in the joined text of `nodes`, in
 * increasing order, as the finders give them): from its first text node to the
 * one that holds its end.
 */
function rangesOfMatches(nodes: readonly TextNodeSpan[], matches: Iterable<{ from: number; to: number }>): RangedMatch[] {
  const out: RangedMatch[] = [];
  let first = 0;
  for (const { from, to } of matches) {
    while (first + 1 < nodes.length && nodes[first + 1].start <= from) first++;
    let last = first;
    while (last + 1 < nodes.length && nodes[last + 1].start < to) last++;
    const range = document.createRange();
    range.setStart(nodes[first].node, from - nodes[first].start);
    range.setEnd(nodes[last].node, to - nodes[last].start);
    out.push({ from, to, range });
  }
  return out;
}

export type { TextNodeSpan, RangedMatch };
export { rangesOfMatches };
