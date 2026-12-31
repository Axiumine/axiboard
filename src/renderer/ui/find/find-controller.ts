// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The state of a find bar, kept outside React: a terminal (built imperatively)
// and the message viewer drive it with open() and close(), the chat from its
// keys. FindWidget draws it (useSyncExternalStore) and sends it what is typed.
//
// The query is checked with the same rules as the editor's find and the Files
// tab's search (text-search.js): an invalid regular expression is said so,
// with its message, and the engine is not asked.
import { buildSearchRegExp } from '../../../../shared/src/text-search';
import { NO_MATCHES } from './find-engine';
import type { FindEngine, FindOption, FindStatus } from './find-engine';
import { pushHistory, readHistory } from './find-history';
import { messageOf } from '../../../common/unknown-values';
import { present } from '../../../common/present';

export interface FindState {
  shown: boolean;
  query: string;
  options: Readonly<Record<FindOption, boolean>>;
  status: FindStatus;
  /** Why the query is not a valid regular expression; '' when it is. */
  error: string;
  /** Moves when the field must take the focus and select its text. */
  focusToken: number;
}

export interface FindController {
  getState: () => FindState;
  subscribe: (listener: () => void) => () => void;
  /** Show the bar: with the selection as what to find when `seed`, the focus in its field. */
  open(opts?: { seed?: boolean }): void;
  /** Hide the bar and take the marks away; the focus goes back to what was searched when `focus`. */
  close(opts?: { focus?: boolean }): void;
  isOpen(): boolean;
  /** The field takes the focus and its text is selected. */
  focus(): void;
  setQuery(text: string): void;
  toggle(option: FindOption): void;
  step(direction: 1 | -1): void;
  /** What is searched was drawn again: search it again. */
  refresh(): void;
  /** Up (-1) and Down (1) in the field: the earlier and later entries of the history. */
  browseHistory(direction: 1 | -1): void;
  dispose(): void;
}

export interface FindControllerOptions {
  /** Wait this long (ms) after typing before searching; 0 searches at once. */
  delay?: number;
  /** The history the field browses and adds to. */
  historyKind?: string;
}

/** What the bar's count says: "3 of 12", "12 found", "No results", "Invalid"; '' with nothing typed. */
export function findCountText(state: Pick<FindState, 'shown' | 'query' | 'error' | 'status'>): string {
  if (!state.shown || !state.query) return '';
  if (state.error) return 'Invalid';
  const { total, active, limited } = state.status;
  if (!total) return 'No results';
  const label = limited ? `${total}+` : String(total);
  return active >= 0 ? `${active + 1} of ${label}` : `${label} found`;
}

/** What a find bar keeps between calls. */
interface Bar {
  readonly engine: FindEngine;
  /** Wait this long (ms) after typing before searching; 0 searches at once. */
  readonly delay: number;
  readonly historyKind: string;
  state: FindState;
  readonly listeners: Set<() => void>;
  timer: ReturnType<typeof setTimeout> | null;
  historyAt: number;
  /** Whether the engine has marks to take away (it is not asked to clear what it never marked). */
  marked: boolean;
}

function newBar(engine: FindEngine, delay: number, historyKind: string): Bar {
  const state: FindState = {
    shown: false,
    query: '',
    options: { matchCase: false, wholeWord: false, isRegex: false },
    status: NO_MATCHES,
    error: '',
    focusToken: 0,
  };
  return { engine, delay, historyKind, state, listeners: new Set(), timer: null, historyAt: -1, marked: false };
}

function update(bar: Bar, patch: Partial<FindState>): void {
  bar.state = { ...bar.state, ...patch };
  for (const listener of [...bar.listeners]) listener();
}

function stopTimer(bar: Bar): void {
  if (bar.timer !== null) clearTimeout(bar.timer);
  bar.timer = null;
}

function unmark(bar: Bar): void {
  if (bar.marked) bar.engine.search(null);
  bar.marked = false;
}

/** Search for what is typed, with the options. */
function run(bar: Bar): void {
  stopTimer(bar);
  if (!bar.state.shown) return;
  const { query, options } = bar.state;
  if (!query) {
    unmark(bar);
    update(bar, { status: NO_MATCHES, error: '' });
    return;
  }
  try {
    // Checked without Match Whole Word, so the message shows the pattern as typed.
    buildSearchRegExp({ query, isRegex: options.isRegex, matchCase: options.matchCase });
  } catch (err) {
    unmark(bar);
    update(bar, { status: NO_MATCHES, error: messageOf(err) });
    return;
  }
  bar.marked = true;
  const status = bar.engine.search({ query, ...options });
  update(bar, { status, error: '' });
}

function openBar(bar: Bar, seed: boolean): void {
  const wasOpen = bar.state.shown;
  const seeded = seed ? bar.engine.seed() : '';
  bar.historyAt = -1;
  update(bar, { shown: true, query: seeded || bar.state.query, focusToken: bar.state.focusToken + 1 });
  if (!wasOpen || seeded) run(bar);
}

function closeBar(bar: Bar, focus: boolean): void {
  if (!bar.state.shown) return;
  pushHistory(bar.historyKind, bar.state.query);
  stopTimer(bar);
  unmark(bar);
  update(bar, { shown: false, status: NO_MATCHES, error: '' });
  if (focus) bar.engine.restoreFocus();
}

function typeQuery(bar: Bar, text: string): void {
  bar.historyAt = -1;
  update(bar, { query: text });
  stopTimer(bar);
  // nosemgrep: ajinabraham.njsscan.eval.eval_node.eval_nodejs -- the timer is given a function, never a string to evaluate
  if (bar.delay > 0 && text) bar.timer = setTimeout(() => run(bar), bar.delay);
  else run(bar);
}

function stepMatch(bar: Bar, direction: 1 | -1): void {
  // Enter while the typing's search waits: that search, on its first match.
  if (bar.timer !== null) {
    run(bar);
    if (direction > 0) {
      pushHistory(bar.historyKind, bar.state.query);
      return;
    }
  }
  if (!bar.state.shown || !bar.state.query || bar.state.error) return;
  update(bar, { status: bar.engine.step(direction) });
  pushHistory(bar.historyKind, bar.state.query);
}

function browseEntries(bar: Bar, direction: 1 | -1): void {
  const list = readHistory(bar.historyKind);
  if (!list.length) return;
  let at = bar.historyAt < 0 ? list.length : bar.historyAt;
  at = Math.max(0, Math.min(list.length, at + direction));
  bar.historyAt = at;
  update(bar, { query: at === list.length ? '' : present(list[at], 'the search in the history') });
  run(bar);
}

export function createFindController(engine: FindEngine, { delay = 0, historyKind = 'find' }: FindControllerOptions = {}): FindController {
  const bar = newBar(engine, delay, historyKind);
  const stopChanges = engine.onChange?.((status) => {
    if (bar.state.shown && bar.state.query && !bar.state.error) update(bar, { status });
  });

  return {
    getState: () => bar.state,
    subscribe(listener) {
      bar.listeners.add(listener);
      return () => {
        bar.listeners.delete(listener);
      };
    },
    open: ({ seed = true } = {}) => openBar(bar, seed),
    close: ({ focus = true } = {}) => closeBar(bar, focus),
    isOpen: () => bar.state.shown,
    focus() {
      update(bar, { focusToken: bar.state.focusToken + 1 });
    },
    setQuery: (text) => typeQuery(bar, text),
    toggle(option) {
      update(bar, { options: { ...bar.state.options, [option]: !bar.state.options[option] } });
      run(bar);
    },
    step: (direction) => stepMatch(bar, direction),
    refresh() {
      if (bar.state.shown) run(bar);
    },
    browseHistory: (direction) => browseEntries(bar, direction),
    dispose() {
      stopTimer(bar);
      stopChanges?.();
      bar.listeners.clear();
    },
  };
}
