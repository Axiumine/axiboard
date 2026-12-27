// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The find bars that search rendered text (the editor's preview, the chat, the
// message viewer) read the text nodes under a root, join their text and look
// for matches in the joined text. This turns those matches back into DOM
// ranges, so each bar can mark them with the CSS Custom Highlight API.

/** A text node, and where its text starts in the text of all the nodes joined. */
interface TextNodeSpan {
  node: Node;
  start: number;
}

/** A match of the joined text, with the DOM range it covers. */
interface RangedMatch {
  from: number;
  to: number;
  range: Range;
}

/**
 * The DOM range of each of `matches` (offsets in the joined text of `nodes`, in
 * increasing order, as the finders give them): from its first text node to the
 * one that holds its end.
 */
function rangesOfMatches(nodes: readonly TextNodeSpan[], matches: Iterable<{ from: number; to: number }, unknown, unknown>): RangedMatch[] {
  const out: RangedMatch[] = [];
  /** Where node `index` starts; a node that is not there starts nowhere (Infinity), so no match reaches it. */
  const startOf = (index: number): number => nodes.at(index)?.start ?? Infinity;
  let first = 0;
  for (const { from, to } of matches) {
    while (startOf(first + 1) <= from) first++;
    let last = first;
    while (startOf(last + 1) < to) last++;
    const head = nodes.at(first);
    const tail = nodes.at(last);
    if (!head || !tail) continue;

    const range = document.createRange();
    range.setStart(head.node, from - head.start);
    range.setEnd(tail.node, to - tail.start);
    out.push({ from, to, range });
  }
  return out;
}

export type { TextNodeSpan, RangedMatch };
export { rangesOfMatches };
