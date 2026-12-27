// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the find bar (find.ts) searches in a rendered preview, where there is no editor.
import * as TextSearchLib from '../../../shared/src/text-search';
import { rangesOfMatches } from '../ui/find/text-node-ranges';
import { searchedText } from './searched-text';
import type { FindTarget, PreviewMatch } from './find-types';

/** Takes away the marks of a preview's matches. */
function clearPreviewHighlights() {
  // Not every engine has the API the types promise.
  const css: Partial<Pick<typeof CSS, 'highlights'>> | undefined = typeof CSS === 'undefined' ? undefined : CSS;
  if (css?.highlights) {
    css.highlights.delete('editor-preview-find');
    css.highlights.delete('editor-preview-find-active');
  }
}

/**
 * What the bar searches in rendered text (a Markdown or JSON preview): the
 * text nodes under `root`, marked with the CSS Custom Highlight API. Text in
 * scripts, styles and buttons is left out.
 */
function domTarget(root: HTMLElement): FindTarget & { clear(): void } {
  let matches: PreviewMatch[] = [];
  let active = -1;
  return {
    canReplace: () => false,
    seed() {
      const selection = window.getSelection();
      if (!selection || !selection.rangeCount || !root.contains(selection.anchorNode)) return '';
      const text = selection.toString();
      return text.includes('\n') ? '' : text;
    },
    scopeFromSelection: () => null,
    setQuery(regex) {
      clearPreviewHighlights();
      matches = [];
      active = -1;
      if (!regex) return;
      const { nodes, text } = searchedText(root);
      matches.push(...rangesOfMatches(nodes, TextSearchLib.findAllMatches(text, regex)));
      if (matches.length && typeof Highlight !== 'undefined') {
        CSS.highlights.set('editor-preview-find', new Highlight(...matches.map((m) => m.range)));
      }
    },
    matches: () => matches,
    selection: () => (active >= 0 && matches[active] ? matches[active] : { from: 0, to: 0 }),
    activeIndex: () => active,
    reveal(match: PreviewMatch) {
      active = matches.indexOf(match);
      if (typeof Highlight !== 'undefined') CSS.highlights.set('editor-preview-find-active', new Highlight(match.range));
      const rect = match.range.getBoundingClientRect();
      const bounds = root.getBoundingClientRect();
      root.scrollBy({ top: rect.top - bounds.top - bounds.height / 2, behavior: 'instant' });
    },
    selectAll() {},
    text: () => '',
    textOf: () => '',
    replace() {},
    large: () => false,
    focus() {
      root.focus({ preventScroll: true });
    },
    gotoLine() {},
    save() {},
    // The JSON reader draws a page of items at a time: the rest are not in the text that is searched.
    note: () => (root.querySelector('.json-reader-more') ? ' in the items shown' : ''),
    clear: clearPreviewHighlights,
  };
}

export { domTarget };
