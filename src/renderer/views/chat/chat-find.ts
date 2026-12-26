// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Find in the Chat (Cmd/Ctrl+F, ui/find's bar): the conversation's text as it
// is drawn, and the text of the blocks that are folded (a tool's details, a
// group of tool calls, the thinking, a notice's detail, a plan to read). A
// folded block is not in the page: its text comes from the data (foldSegments)
// and is searched where the block is; going to one of its matches opens the
// block (and the group around it), then the match is marked in the page.
//
// The matches in the page are ranges of its own text, drawn with the CSS
// highlight registry ('chat-find', 'chat-find-active'), one row (message,
// tool call, group) at a time, so a match never spans two of them. While the
// bar is open, new messages search again without moving the view.
import type { ChatRow } from '../../../../shared/src/chat/chat-groups';
import { planOf } from '../../../../shared/src/chat/file-refs';
import { genUiOf } from '../../../../shared/src/chat/genui';
import { questionsOf } from '../../../../shared/src/chat/questions';
import type { ChatItem } from '../../../../shared/src/chat/transcript';
import * as TextSearchLib from '../../../../shared/src/text-search';
import { NO_MATCHES } from '../../ui/find/find-engine';
import { rangesOfMatches } from '../../ui/find/text-node-ranges';
import type { FindEngine, FindStatus } from '../../ui/find/find-engine';
import { toolDetailsText, toolName } from './ToolRows';

const MATCH_LIMIT = TextSearchLib.MATCH_LIMIT;

/** What the search leaves out of the page's text: controls, not what was said. */
const SKIP = 'script, style, [aria-hidden="true"], .chat-copy, .chat-btn, .chat-link, .chat-code-head, .chat-earlier, .chat-time, .chat-empty';

// ── The text of the folded blocks ──────────────────────────────────

const quote = (id: string) => id.replace(/["\\]/g, '\\$&');
const headOf = (id: string) => `[data-find-head="${quote(id)}"]`;
const contentOf = (id: string) => `[data-find-content="${quote(id)}"]`;

/**
 * Text a folded block holds: `open` the blocks to open to show it (the
 * outermost first), `target` the element that shows it then.
 */
export interface FoldSegment {
  text: string;
  open: string[];
  target: string;
}

/** A tool call or the thinking inside a group: its head, then what it opens to. */
function innerSegments(item: ChatItem, outer: string[]): FoldSegment[] {
  if (item.kind === 'tool') {
    return [
      { text: toolName(item.name) + item.summary, open: outer, target: headOf(item.id) },
      { text: toolDetailsText(item), open: [...outer, item.id], target: contentOf(item.id) },
    ];
  }
  if (item.kind === 'thinking') {
    return [
      { text: 'Thinking', open: outer, target: headOf(item.id) },
      { text: item.text, open: [...outer, item.id], target: contentOf(item.id) },
    ];
  }
  return [];
}

/** The text of every block that can be folded, by the block's id. */
export function foldSegments(rows: ChatRow[], questionCards = false): Map<string, FoldSegment[]> {
  const folds = new Map<string, FoldSegment[]>();
  const own = (id: string, text: string | undefined) => {
    if (text) folds.set(id, [{ text, open: [id], target: contentOf(id) }]);
  };
  for (const row of rows) {
    if (row.kind === 'tools') {
      folds.set(row.id, row.items.flatMap((item) => innerSegments(item, [row.id])));
      for (const item of row.items) {
        const content = innerSegments(item, []).slice(1);
        if (content.length) folds.set(item.id, content);
      }
      continue;
    }
    if (row.kind !== 'item') continue;
    const item = row.item;
    if (item.kind === 'tool') {
      // Cards with nothing folded: their text is in the page.
      if (genUiOf(item) || (questionCards && questionsOf(item))) continue;
      const plan = planOf(item);
      own(item.id, plan ? plan.text : toolDetailsText(item));
    } else if (item.kind === 'thinking') {
      own(item.id, item.text);
    } else if (item.kind === 'notice') {
      own(item.id, item.detail);
    }
  }
  return folds;
}

// ── The engine ─────────────────────────────────────────────────────

type DomMatch = { kind: 'dom'; range: Range; row: Element };
type HiddenMatch = { kind: 'hidden'; segment: FoldSegment; ordinal: number; row: Element; block: Element };
type Match = DomMatch | HiddenMatch;

interface HighlightLike { add(range: Range): void }
type HighlightPage = {
  CSS?: { highlights?: { set(name: string, highlight: HighlightLike): void; delete(name: string): void } };
  Highlight?: new (...ranges: Range[]) => HighlightLike;
};

export interface ChatFindHost {
  /** The element of the rows (.chat-column), null while the conversation loads. */
  column(): HTMLElement | null;
  /** The element that scrolls (.chat-scroll). */
  scroller(): HTMLElement | null;
  /** The text of the folded blocks (foldSegments of the rows shown). */
  folds(): Map<string, FoldSegment[]>;
  /** Open these blocks (ChatFindContext). */
  open(ids: string[]): void;
  /** The bar closed: where the focus goes back. */
  focus(): void;
  /** The user went to a match: what waits to move the view gives way. */
  moved?(): void;
}

export interface ChatFindEngine extends FindEngine {
  /** The rows were drawn again (or the column replaced): search again, keeping the current match. */
  contentChanged(): void;
  dispose(): void;
}

/** Where something is drawn (nothing laid out, as in a test: at 0). */
function rectOf(target: { getBoundingClientRect?: () => DOMRect }): { top: number; bottom: number; height: number } {
  const rect = typeof target.getBoundingClientRect === 'function' ? target.getBoundingClientRect() : null;
  return rect ? { top: rect.top, bottom: rect.bottom, height: rect.height } : { top: 0, bottom: 0, height: 0 };
}

/** By its nodeType: the detached sidebar's window has classes of its own. */
const isElementNode = (node: Node): node is Element => node.nodeType === 1;

/** How long new messages wait before the search runs again. */
const REFRESH_DELAY = 80;

export function createChatFindEngine(host: ChatFindHost): ChatFindEngine {
  const page: HighlightPage = window;
  let regex: RegExp | null = null;
  let matches: Match[] = [];
  let active = -1;
  // The current match, kept across a new search of the same query: its row and its place among the row's matches.
  let anchor: { row: Element; index: number } | null = null;
  // A match in a block being opened: found again in the page once the block shows its text.
  let pending: { target: string; ordinal: number } | null = null;
  let observed: HTMLElement | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const listeners = new Set<(status: FindStatus) => void>();
  const observer = typeof MutationObserver !== 'undefined' ? new MutationObserver(() => schedule()) : null;

  const status = (): FindStatus => ({ total: matches.length, active, limited: matches.length >= MATCH_LIMIT });
  const notify = () => { const s = status(); for (const listener of [...listeners]) listener(s); };

  function schedule(delay = REFRESH_DELAY) {
    if (!regex) return;
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => { timer = null; refresh(); }, delay);
  }

  /** Watch the rows' element for new messages and blocks that open. */
  function watch() {
    const column = host.column();
    if (!observer || column === observed) return;
    observer.disconnect();
    observed = column;
    if (column) observer.observe(column, { childList: true, subtree: true, characterData: true });
  }

  function paint() {
    const registry = page.CSS?.highlights;
    if (!registry || !page.Highlight) return;
    const ranges = matches.flatMap((m) => (m.kind === 'dom' ? [m.range] : []));
    if (ranges.length) registry.set('chat-find', new page.Highlight(...ranges));
    else registry.delete('chat-find');
    const current = matches[active];
    if (current && current.kind === 'dom') registry.set('chat-find-active', new page.Highlight(current.range));
    else registry.delete('chat-find-active');
  }

  function unpaint() {
    page.CSS?.highlights?.delete('chat-find');
    page.CSS?.highlights?.delete('chat-find-active');
  }

  /** Every match, in the order of the page: the text drawn, and a folded block's text after its head. */
  function collect(): Match[] {
    const column = host.column();
    if (!column || !regex) return [];
    const search = regex;
    const folds = host.folds();
    const out: Match[] = [];
    for (const row of Array.from(column.children)) {
      let nodes: { node: Node; start: number }[] = [];
      let text = '';
      const flush = () => {
        if (text && out.length < MATCH_LIMIT) {
          for (const { range } of rangesOfMatches(nodes, TextSearchLib.findAllMatches(text, search, null, MATCH_LIMIT - out.length))) {
            out.push({ kind: 'dom', range, row });
          }
        }
        nodes = [];
        text = '';
      };
      const visit = (el: Element) => {
        if (el.matches(SKIP)) return;
        for (const child of Array.from(el.childNodes)) {
          if (child.nodeType === 3) {
            nodes.push({ node: child, start: text.length });
            text += child.nodeValue || '';
          } else if (isElementNode(child)) {
            visit(child);
          }
        }
        const id = el.getAttribute('data-find-block');
        if (!id || el.getAttribute('data-find-open') === 'true') return;
        flush();
        for (const segment of folds.get(id) || []) {
          let ordinal = 0;
          for (const _ of TextSearchLib.findAllMatches(segment.text, search, null, MATCH_LIMIT - out.length)) {
            out.push({ kind: 'hidden', segment, ordinal: ordinal++, row, block: el });
          }
        }
      };
      visit(row);
      flush();
      if (out.length >= MATCH_LIMIT) break;
    }
    return out;
  }

  /** Where a match is on screen (a folded one: where its block ends). */
  function topOf(m: Match): number {
    return m.kind === 'dom' ? rectOf(m.range).top : rectOf(m.block).bottom;
  }

  function view(): { top: number; bottom: number } {
    const scroller = host.scroller();
    return scroller ? rectOf(scroller) : { top: 0, bottom: 0 };
  }

  function setAnchor() {
    const current = matches[active];
    if (!current) { anchor = null; return; }
    anchor = { row: current.row, index: matches.filter((m) => m.row === current.row).indexOf(current) };
  }

  /** The current match in the middle of the view, when it is not in it. */
  function scrollToActive() {
    const current = matches[active];
    const scroller = host.scroller();
    if (!current || current.kind !== 'dom' || !scroller) return;
    host.moved?.();
    const [rect, bounds] = [rectOf(current.range), rectOf(scroller)];
    if (rect.top >= bounds.top + 8 && rect.bottom <= bounds.bottom - 8) return;
    scroller.scrollBy?.({ top: rect.top - bounds.top - bounds.height / 2, behavior: 'instant' as ScrollBehavior });
  }

  /** Go to match `index`: one in the page is marked; one in a folded block opens the block first. */
  function reveal(index: number) {
    const m = matches[index];
    /* v8 ignore next -- unreachable: the callers pass the index of a match; the guard narrows the type */
    if (!m) return;
    active = index;
    setAnchor();
    if (m.kind === 'dom') {
      pending = null;
      paint();
      scrollToActive();
      return;
    }
    pending = { target: m.segment.target, ordinal: m.ordinal };
    paint();
    host.open(m.segment.open);
    schedule(0);
  }

  /** Search the page again (new messages, a block that opened), keeping the current match. */
  function refresh() {
    watch();
    const previous = anchor;
    matches = collect();
    active = -1;
    if (pending) {
      const target = host.column()?.querySelector(pending.target);
      if (target) {
        const inside = matches.flatMap((m, i) => (m.kind === 'dom' && target.contains(m.range.startContainer) ? [i] : []));
        const ordinal = pending.ordinal;
        pending = null;
        if (inside.length) {
          active = inside[Math.min(ordinal, inside.length - 1)];
          setAnchor();
          paint();
          scrollToActive();
          notify();
          return;
        }
      }
    }
    if (previous && previous.row.isConnected) {
      const same = matches.flatMap((m, i) => (m.row === previous.row ? [i] : []));
      if (same.length) active = same[Math.min(previous.index, same.length - 1)];
    }
    setAnchor();
    paint();
    notify();
  }

  return {
    search(query) {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      pending = null;
      anchor = null;
      active = -1;
      if (!query) {
        regex = null;
        matches = [];
        observer?.disconnect();
        observed = null;
        unpaint();
        return NO_MATCHES;
      }
      try {
        regex = TextSearchLib.documentRegExp(query);
      } catch {
        regex = null;
        matches = [];
        unpaint();
        return NO_MATCHES;
      }
      watch();
      matches = collect();
      // The first match in sight (in the page, not folded): typing does not open blocks.
      const { top, bottom } = view();
      const start = matches.findIndex((m) => m.kind === 'dom' && topOf(m) >= top && topOf(m) <= bottom);
      if (start >= 0) reveal(start);
      else paint();
      return status();
    },
    step(direction) {
      if (!regex || !matches.length) return status();
      let next: number;
      if (active < 0) {
        const { top, bottom } = view();
        if (direction > 0) {
          next = matches.findIndex((m) => topOf(m) >= top);
          if (next < 0) next = 0;
        } else {
          next = -1;
          for (let i = matches.length - 1; i >= 0 && next < 0; i--) if (topOf(matches[i]) <= bottom) next = i;
          if (next < 0) next = matches.length - 1;
        }
      } else {
        next = (active + direction + matches.length) % matches.length;
      }
      reveal(next);
      return status();
    },
    seed() {
      const selection = window.getSelection();
      const column = host.column();
      if (!selection || !selection.rangeCount || !column || !column.contains(selection.anchorNode)) return '';
      const text = selection.toString();
      return text.includes('\n') ? '' : text;
    },
    onChange(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    restoreFocus() { host.focus(); },
    contentChanged() { schedule(); },
    dispose() {
      if (timer !== null) clearTimeout(timer);
      timer = null;
      observer?.disconnect();
      listeners.clear();
      unpaint();
    },
  };
}
