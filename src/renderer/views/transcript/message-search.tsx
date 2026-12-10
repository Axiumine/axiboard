// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Search rendered message text without rewriting Markdown or its event handlers
// (message-search.js): a find bar over the viewer, the matches kept as ranges
// of the page's own text and drawn with the CSS highlight registry. The bar is
// ui/find's FindWidget (Match Case, Match Whole Word, Use Regular Expression);
// the search works on the messages' own DOM.

import { createPortal } from 'react-dom';
import * as TextSearchLib from '../../../../shared/src/text-search';
import { mountIsland } from '../../app/mount';
import { createFindController } from '../../ui/find/find-controller';
import { NO_MATCHES } from '../../ui/find/find-engine';
import type { FindEngine, FindStatus } from '../../ui/find/find-engine';
import { FindWidget } from '../../ui/find/FindWidget';

export interface MessageSearch {
  open(): void;
  close(focus?: boolean): void;
  refresh(): void;
}

interface HighlightLike { add(range: Range): void }
interface HighlightRegistry { set(name: string, highlight: HighlightLike): void; delete(name: string): void }
type PageWindow = Window & {
  CSS: { highlights: HighlightRegistry };
  Highlight: new (...ranges: Range[]) => HighlightLike;
};

/** The matches in the viewer's messages, each entry searched on its own so a match cannot cross messages. */
function createMessageFindEngine(body: HTMLElement): FindEngine {
  const page = window as unknown as PageWindow;
  let matches: Range[] = [];
  let active = -1;

  const status = (): FindStatus => ({ total: matches.length, active, limited: matches.length >= TextSearchLib.MATCH_LIMIT });

  function clear(): void {
    page.CSS.highlights.delete('message-find');
    page.CSS.highlights.delete('message-find-active');
    matches = []; active = -1;
  }

  function goTo(index: number): void {
    if (!matches.length) return;
    active = (index + matches.length) % matches.length;
    const range = matches[active];
    // A result may span inline Markdown elements inside a collapsed section.
    for (let el = range.startContainer.parentElement; el && el !== body; el = el.parentElement) {
      if (el.classList.contains('jsonl-tool-body') && el.style.display === 'none') {
        el.style.display = '';
        el.previousElementSibling?.classList.add('expanded');
      }
    }
    page.CSS.highlights.set('message-find-active', new page.Highlight(range));
    const rect = range.getBoundingClientRect();
    const bounds = body.getBoundingClientRect();
    body.scrollBy({ top: rect.top - bounds.top - bounds.height / 2, behavior: 'instant' });
  }

  return {
    search(query) {
      clear();
      if (!query) return NO_MATCHES;
      let pattern: RegExp;
      try { pattern = TextSearchLib.documentRegExp(query); } catch { return NO_MATCHES; }
      for (const entry of body.children) {
        const nodes: { node: Text; start: number }[] = [];
        let text = '';
        const walker = document.createTreeWalker(entry, 4 /* NodeFilter.SHOW_TEXT */);
        for (let node: Node | null; (node = walker.nextNode());) {
          if (node.parentElement?.closest('script, style, button')) continue;
          nodes.push({ node: node as Text, start: text.length });
          text += node.nodeValue;
        }
        let first = 0;
        for (const { from, to } of TextSearchLib.findAllMatches(text, pattern, null, TextSearchLib.MATCH_LIMIT - matches.length)) {
          while (first + 1 < nodes.length && nodes[first + 1].start <= from) first++;
          let last = first;
          while (last + 1 < nodes.length && nodes[last + 1].start < to) last++;
          const range = document.createRange();
          range.setStart(nodes[first].node, from - nodes[first].start);
          range.setEnd(nodes[last].node, to - nodes[last].start);
          matches.push(range);
        }
        if (matches.length >= TextSearchLib.MATCH_LIMIT) break;
      }
      const highlight = new page.Highlight();
      for (const range of matches) highlight.add(range);
      page.CSS.highlights.set('message-find', highlight);
      if (matches.length) goTo(0);
      return status();
    },
    step(direction) {
      goTo(active + direction);
      return status();
    },
    seed() {
      const selection = window.getSelection();
      const text = selection?.rangeCount && body.contains(selection.anchorNode) && body.contains(selection.focusNode)
        ? selection.toString() : '';
      return text.includes('\n') ? '' : text;
    },
    restoreFocus() {
      body.tabIndex = -1;
      body.focus({ preventScroll: true });
    },
  };
}

export function createMessageSearch(viewer: HTMLElement, body: HTMLElement): MessageSearch {
  const engine = createMessageFindEngine(body);
  const controller = createFindController(engine, { delay: 100 });
  // The bar is React, portalled to the end of the viewer from a root of its own (never in the page).
  const root = document.createElement('div');
  mountIsland(root, createPortal(
    <FindWidget controller={controller} className="message-search-bar" label="Find in messages" />, viewer), { sync: true });
  return {
    open() { controller.open(); },
    close(focus = true) { controller.close({ focus }); },
    refresh() { controller.refresh(); },
  };
}
