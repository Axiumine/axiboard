// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The text of a rendered preview (a Markdown or JSON one), as the find bar searches it.
import { present } from '../../common/present';

/** The text nodes of a preview that are searched, with where each starts in their text joined; text in scripts, styles and buttons is left out. */
function searchedText(root: HTMLElement): { nodes: { node: Node; start: number }[]; text: string } {
  const nodes: { node: Node; start: number }[] = [];
  let text = '';
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.parentElement && node.parentElement.closest('script, style, button')) continue;
    nodes.push({ node, start: text.length });
    text += present(node.nodeValue, 'text of a text node');
  }
  return { nodes, text };
}

export { searchedText };
