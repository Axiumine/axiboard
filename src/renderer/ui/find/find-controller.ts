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
  getState(): FindState;
  subscribe(listener: () => void): () => void;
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

export function createFindController(engine: FindEngine, { delay = 0, historyKind = 'find' }: FindControllerOptions = {}): FindController {
  let state: FindState = {
    shown: false,
    query: '',
    options: { matchCase: false, wholeWord: false, isRegex: false },
    status: NO_MATCHES,
    error: '',
    focusToken: 0,
  };
  const listeners = new Set<() => void>();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let historyAt = -1;
  // Whether the engine has marks to take away (it is not asked to clear what it never marked).
  let marked = false;

  const set = (patch: Partial<FindState>) => {
    state = { ...state, ...patch };
    for (const listener of [...listeners]) listener();
  };

  const stopTimer = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  function unmark() {
    if (marked) engine.search(null);
    marked = false;
  }

  /** Search for what is typed, with the options. */
  function run() {
    stopTimer();
    if (!state.shown) return;
    const { query, options } = state;
    if (!query) {
      unmark();
      set({ status: NO_MATCHES, error: '' });
      return;
    }
    try {
      // Checked without Match Whole Word, so the message shows the pattern as typed.
      buildSearchRegExp({ query, isRegex: options.isRegex, matchCase: options.matchCase });
    } catch (err) {
      unmark();
      set({ status: NO_MATCHES, error: messageOf(err) });
      return;
    }
    marked = true;
    const status = engine.search({ query, ...options });
    set({ status, error: '' });
  }

  const stopChanges = engine.onChange?.((status) => {
    if (state.shown && state.query && !state.error) set({ status });
  });

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    open({ seed = true } = {}) {
      const wasOpen = state.shown;
      const seeded = seed ? engine.seed() : '';
      historyAt = -1;
      set({ shown: true, query: seeded || state.query, focusToken: state.focusToken + 1 });
      if (!wasOpen || seeded) run();
    },
    close({ focus = true } = {}) {
      if (!state.shown) return;
      pushHistory(historyKind, state.query);
      stopTimer();
      unmark();
      set({ shown: false, status: NO_MATCHES, error: '' });
      if (focus) engine.restoreFocus();
    },
    isOpen: () => state.shown,
    focus() { set({ focusToken: state.focusToken + 1 }); },
    setQuery(text) {
      historyAt = -1;
      set({ query: text });
      stopTimer();
      if (delay > 0 && text) timer = setTimeout(run, delay);
      else run();
    },
    toggle(option) {
      set({ options: { ...state.options, [option]: !state.options[option] } });
      run();
    },
    step(direction) {
      // Enter while the typing's search waits: that search, on its first match.
      if (timer !== null) {
        run();
        if (direction > 0) { pushHistory(historyKind, state.query); return; }
      }
      if (!state.shown || !state.query || state.error) return;
      set({ status: engine.step(direction) });
      pushHistory(historyKind, state.query);
    },
    refresh() { if (state.shown) run(); },
    browseHistory(direction) {
      const list = readHistory(historyKind);
      if (!list.length) return;
      let at = historyAt < 0 ? list.length : historyAt;
      at = Math.max(0, Math.min(list.length, at + direction));
      historyAt = at;
      set({ query: at === list.length ? '' : list[at] });
      run();
    },
    dispose() {
      stopTimer();
      stopChanges?.();
      listeners.clear();
    },
  };
}
