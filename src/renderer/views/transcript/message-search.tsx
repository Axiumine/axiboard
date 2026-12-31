// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Search rendered message text without rewriting Markdown or its event handlers
// (message-search.js): a find bar over the viewer, the matches kept as ranges
// of the page's own text and drawn with the CSS highlight registry. The bar is
// ui/find's FindWidget (Match Case, Match Whole Word, Use Regular Expression);
// the search works on the messages' own DOM.

import { createPortal } from 'react-dom';
import { present } from '../../../common/present';
import * as TextSearchLib from '../../../../shared/src/text-search';
import { mountIsland } from '../../app/mount';
import { createFindController } from '../../ui/find/find-controller';
import { NO_MATCHES } from '../../ui/find/find-engine';
import { rangesOfMatches } from '../../ui/find/text-node-ranges';
import type { FindEngine, FindStatus } from '../../ui/find/find-engine';
import { FindWidget } from '../../ui/find/FindWidget';

export interface MessageSearch {
  open(): void;
  close(focus?: boolean): void;
  refresh(): void;
}

// A tree walker of text gives only text nodes (by nodeType: another window's nodes have other classes).
const isText = (node: Node): node is Text => node.nodeType === 3;

/** What is searched when it is not a viewer's messages (views/diff-find). */
export interface SearchOf {
  /** Searched each on its own; the messages are the body's children. */
  entries: () => Iterable<Element>;
  /** Brings a match into view; the body scrolls to it without this. */
  reveal: (range: Range) => void;
  label: string;
  className: string;
}

/** The match in the middle of what the viewer shows. */
function scrollBodyTo(body: HTMLElement, range: Range): void {
  const rect = range.getBoundingClientRect();
  const bounds = body.getBoundingClientRect();
  body.scrollBy({ top: rect.top - bounds.top - bounds.height / 2, behavior: 'instant' });
}

/** What the engine holds: where it searches, and the matches. */
interface Finding {
  body: HTMLElement;
  of: SearchOf | undefined;
  page: Window & typeof globalThis;
  reveal: (range: Range) => void;
  matches: Range[];
  active: number;
}

const statusOf = (f: Finding): FindStatus => ({ total: f.matches.length, active: f.active, limited: f.matches.length >= TextSearchLib.MATCH_LIMIT });

function clear(f: Finding): void {
  f.page.CSS.highlights.delete('message-find');
  f.page.CSS.highlights.delete('message-find-active');
  f.matches = [];
  f.active = -1;
}

function goTo(f: Finding, index: number): void {
  if (!f.matches.length) return;
  f.active = (index + f.matches.length) % f.matches.length;
  const range = present(f.matches[f.active], 'match');
  // A result may span inline Markdown elements inside a collapsed section.
  for (let el = range.startContainer.parentElement; el && el !== f.body; el = el.parentElement) {
    if (el.classList.contains('jsonl-tool-body') && el.style.display === 'none') {
      el.style.display = '';
      el.previousElementSibling?.classList.add('expanded');
    }
  }
  f.page.CSS.highlights.set('message-find-active', new f.page.Highlight(range));
  f.reveal(range);
}

/** The text of an entry, and where each of its text nodes starts in it. */
function textOfEntry(entry: Element): { nodes: { node: Text; start: number }[]; text: string } {
  const nodes: { node: Text; start: number }[] = [];
  let text = '';
  const walker = document.createTreeWalker(entry, 4 /* NodeFilter.SHOW_TEXT */);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!isText(node) || node.parentElement?.closest('script, style, button')) continue;
    nodes.push({ node, start: text.length });
    text += node.nodeValue;
  }
  return { nodes, text };
}

function search(f: Finding, query: Parameters<FindEngine['search']>[0]): ReturnType<FindEngine['search']> {
  clear(f);
  if (!query) return NO_MATCHES;
  let pattern: RegExp;
  try {
    pattern = TextSearchLib.documentRegExp(query);
  } catch {
    return NO_MATCHES;
  }
  for (const entry of f.of ? f.of.entries() : f.body.children) {
    const { nodes, text } = textOfEntry(entry);
    for (const { range } of rangesOfMatches(nodes, TextSearchLib.findAllMatches(text, pattern, null, TextSearchLib.MATCH_LIMIT - f.matches.length))) {
      f.matches.push(range);
    }
    if (f.matches.length >= TextSearchLib.MATCH_LIMIT) break;
  }
  const highlight = new f.page.Highlight();
  for (const range of f.matches) highlight.add(range);
  f.page.CSS.highlights.set('message-find', highlight);
  if (f.matches.length) goTo(f, 0);
  return statusOf(f);
}

/** The text selected in the viewer, to search for; none when it is of several lines. */
function selectedIn(body: HTMLElement): string {
  const selection = window.getSelection();
  const text = selection?.rangeCount && body.contains(selection.anchorNode) && body.contains(selection.focusNode) ? selection.toString() : '';
  return text.includes('\n') ? '' : text;
}

/** The matches in the viewer's messages, each entry searched on its own so a match cannot cross messages. */
function createMessageFindEngine(body: HTMLElement, of?: SearchOf): FindEngine {
  const reveal =
    of?.reveal ??
    ((range: Range) => {
      scrollBodyTo(body, range);
    });
  const f: Finding = { body, of, page: window, reveal, matches: [], active: -1 };
  return {
    search: (query) => search(f, query),
    step(direction) {
      goTo(f, f.active + direction);
      return statusOf(f);
    },
    seed: () => selectedIn(body),
    restoreFocus() {
      body.tabIndex = -1;
      body.focus({ preventScroll: true });
    },
  };
}

export function createMessageSearch(viewer: HTMLElement, body: HTMLElement, of?: SearchOf): MessageSearch {
  const engine = createMessageFindEngine(body, of);
  const controller = createFindController(engine, { delay: 100 });
  // The bar is React, portalled to the end of the viewer from a root of its own (never in the page).
  const root = document.createElement('div');
  mountIsland(root, createPortal(<FindWidget controller={controller} className={of?.className ?? 'message-search-bar'} label={of?.label ?? 'Find in messages'} />, viewer), { sync: true });
  return {
    open() {
      controller.open();
    },
    close(focus = true) {
      controller.close({ focus });
    },
    refresh() {
      controller.refresh();
    },
  };
}
