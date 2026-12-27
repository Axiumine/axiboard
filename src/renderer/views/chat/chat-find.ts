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
import * as TextSearchLib from '../../../../shared/src/text-search';
import { NO_MATCHES } from '../../ui/find/find-engine';
import type { FindEngine, FindQuery, FindStatus } from '../../ui/find/find-engine';
import type { FoldSegment } from './chat-find-folds';
import { MATCH_LIMIT, collectMatches, firstInSight, inRow, insideOf, paintMatches, rectOf, stepFromView, unpaintMatches } from './chat-find-matches';
import type { Bounds, HighlightPage, Match } from './chat-find-matches';

export { foldSegments } from './chat-find-folds';
export type { FoldSegment } from './chat-find-folds';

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

/** How long new messages wait before the search runs again. */
const REFRESH_DELAY = 80;

/** The current match, kept across a new search of the same query: its row and its place among the row's matches. */
type Anchor = { row: Element; index: number };
/** A match in a block being opened: found again in the page once the block shows its text. */
type Pending = { target: string; ordinal: number };

interface State {
  host: ChatFindHost;
  page: HighlightPage;
  regex: RegExp | null;
  matches: Match[];
  active: number;
  anchor: Anchor | null;
  pending: Pending | null;
  observed: HTMLElement | null;
  observer: MutationObserver | null;
  timer: ReturnType<typeof setTimeout> | null;
  listeners: Set<(status: FindStatus) => void>;
}

const statusOf = ({ matches, active }: State): FindStatus => ({ total: matches.length, active, limited: matches.length >= MATCH_LIMIT });

const matchAt = (state: State, index: number): Match | undefined => state.matches[index];

function notify(state: State): void {
  const status = statusOf(state);
  for (const listener of [...state.listeners]) listener(status);
}

function stopTimer(state: State): void {
  if (state.timer !== null) clearTimeout(state.timer);
  state.timer = null;
}

function schedule(state: State, delay = REFRESH_DELAY): void {
  if (!state.regex) return;
  stopTimer(state);
  state.timer = setTimeout(() => {
    state.timer = null;
    refresh(state);
  }, delay);
}

/** Watch the rows' element for new messages and blocks that open. */
function watch(state: State): void {
  const column = state.host.column();
  if (!state.observer || column === state.observed) return;
  state.observer.disconnect();
  state.observed = column;
  if (column) state.observer.observe(column, { childList: true, subtree: true, characterData: true });
}

const paint = (state: State): void => paintMatches(state.page, state.matches, matchAt(state, state.active));

function collect(state: State): Match[] {
  const column = state.host.column();
  if (!column || !state.regex) return [];
  return collectMatches(column, state.regex, state.host.folds());
}

function viewOf(state: State): Bounds {
  const scroller = state.host.scroller();
  return scroller ? rectOf(scroller) : { top: 0, bottom: 0 };
}

function setAnchor(state: State): void {
  const current = matchAt(state, state.active);
  if (!current) {
    state.anchor = null;
    return;
  }
  state.anchor = { row: current.row, index: inRow(state.matches, current.row).indexOf(state.active) };
}

/** The current match in the middle of the view, when it is not in it. */
function scrollToActive(state: State): void {
  const current = matchAt(state, state.active);
  const scroller = state.host.scroller();
  if (!current || current.kind !== 'dom' || !scroller) return;
  state.host.moved?.();
  const [rect, bounds] = [rectOf(current.range), rectOf(scroller)];
  if (rect.top >= bounds.top + 8 && rect.bottom <= bounds.bottom - 8) return;
  // Not every page has it (jsdom has not).
  const mover: { scrollBy?: (options: ScrollToOptions) => void } = scroller;
  mover.scrollBy?.({ top: rect.top - bounds.top - bounds.height / 2, behavior: 'instant' });
}

/** Go to match `index`: one in the page is marked; one in a folded block opens the block first. */
function reveal(state: State, index: number): void {
  const m = matchAt(state, index);
  /* v8 ignore next -- unreachable: the callers pass the index of a match; the guard narrows the type */
  if (!m) return;
  state.active = index;
  setAnchor(state);
  if (m.kind === 'dom') {
    state.pending = null;
    paint(state);
    scrollToActive(state);
    return;
  }
  state.pending = { target: m.segment.target, ordinal: m.ordinal };
  paint(state);
  state.host.open(m.segment.open);
  schedule(state, 0);
}

/** The block being opened shows its text: its match is the current one. */
function showPending(state: State, pending: Pending): boolean {
  const target = state.host.column()?.querySelector(pending.target);
  if (!target) return false;
  state.pending = null;
  const found = insideOf(state.matches, target)
    .slice(0, pending.ordinal + 1)
    .at(-1);
  if (found === undefined) return false;
  state.active = found;
  setAnchor(state);
  paint(state);
  scrollToActive(state);
  notify(state);
  return true;
}

/** Search the page again (new messages, a block that opened), keeping the current match. */
function refresh(state: State): void {
  watch(state);
  const previous = state.anchor;
  state.matches = collect(state);
  state.active = -1;
  if (state.pending && showPending(state, state.pending)) return;
  if (previous?.row.isConnected) {
    state.active =
      inRow(state.matches, previous.row)
        .slice(0, previous.index + 1)
        .at(-1) ?? -1;
  }
  setAnchor(state);
  paint(state);
  notify(state);
}

/** No query: nothing is marked. */
function clear(state: State): FindStatus {
  state.regex = null;
  state.matches = [];
  unpaintMatches(state.page);
  return NO_MATCHES;
}

function searchFor(state: State, query: FindQuery | null): FindStatus {
  stopTimer(state);
  state.pending = null;
  state.anchor = null;
  state.active = -1;
  if (!query) {
    state.observer?.disconnect();
    state.observed = null;
    return clear(state);
  }
  try {
    state.regex = TextSearchLib.documentRegExp(query);
  } catch {
    return clear(state);
  }
  watch(state);
  state.matches = collect(state);
  const start = firstInSight(state.matches, viewOf(state));
  if (start >= 0) reveal(state, start);
  else paint(state);
  return statusOf(state);
}

function stepBy(state: State, direction: 1 | -1): FindStatus {
  const { matches, active } = state;
  if (!state.regex || !matches.length) return statusOf(state);
  const next = active < 0 ? stepFromView(matches, direction, viewOf(state)) : (active + direction + matches.length) % matches.length;
  reveal(state, next);
  return statusOf(state);
}

/** The text selected in the conversation, on one line. */
function selectedText(host: ChatFindHost): string {
  const selection = window.getSelection();
  const column = host.column();
  if (!selection || !selection.rangeCount || !column || !column.contains(selection.anchorNode)) return '';
  const text = selection.toString();
  return text.includes('\n') ? '' : text;
}

function dispose(state: State): void {
  stopTimer(state);
  state.observer?.disconnect();
  state.listeners.clear();
  unpaintMatches(state.page);
}

export function createChatFindEngine(host: ChatFindHost): ChatFindEngine {
  const state: State = {
    host,
    page: window,
    regex: null,
    matches: [],
    active: -1,
    anchor: null,
    pending: null,
    observed: null,
    observer: null,
    timer: null,
    listeners: new Set(),
  };
  if (typeof MutationObserver !== 'undefined') state.observer = new MutationObserver(() => schedule(state));
  return {
    search: (query) => searchFor(state, query),
    step: (direction) => stepBy(state, direction),
    seed: () => selectedText(host),
    onChange(listener) {
      state.listeners.add(listener);
      return () => {
        state.listeners.delete(listener);
      };
    },
    restoreFocus() {
      host.focus();
    },
    contentChanged() {
      schedule(state);
    },
    dispose: () => dispose(state),
  };
}
