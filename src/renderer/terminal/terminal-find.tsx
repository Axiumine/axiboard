// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Find in a terminal (Cmd/Ctrl+F): the find bar of ui/find over xterm's
// SearchAddon, which takes the bar's options as they are (regex,
// caseSensitive, wholeWord) and says how many matches there are and which one
// is current (onDidChangeResults, with decorations on). terminal-manager.ts
// mounts it in each terminal's container.
import type { Terminal } from '@xterm/xterm';
import type { ISearchOptions, SearchAddon } from '@xterm/addon-search';
import { mountIsland, unmountIsland } from '../app/mount';
import { createFindController } from '../ui/find/find-controller';
import type { FindController } from '../ui/find/find-controller';
import { NO_MATCHES } from '../ui/find/find-engine';
import type { FindEngine, FindQuery, FindStatus } from '../ui/find/find-engine';
import { FindWidget } from '../ui/find/FindWidget';

export type SearchDecorations = NonNullable<ISearchOptions['decorations']>;

/** SearchAddon's default: past this many matches it stops counting (resultIndex -1). */
const HIGHLIGHT_LIMIT = 1000;

const sameOptions = (a: FindQuery, b: FindQuery) => a.isRegex === b.isRegex && a.matchCase === b.matchCase && a.wholeWord === b.wholeWord;

type SearchAddonLike = Pick<SearchAddon, 'findNext' | 'findPrevious' | 'clearDecorations'> & Partial<Pick<SearchAddon, 'onDidChangeResults'>>;

export interface TerminalFindEngine extends FindEngine {
  dispose(): void;
}

/** The add-on's options for a query: the bar's three, and the decorations of the theme as it is now. */
const searchOptions = (q: FindQuery, decorations: () => SearchDecorations): ISearchOptions => ({
  regex: q.isRegex,
  caseSensitive: q.matchCase,
  wholeWord: q.wholeWord,
  decorations: decorations(),
});

/** What the bar starts with: the selection, unless it has more than one line. */
function oneLineSelection(terminal: Pick<Terminal, 'getSelection'>): string {
  const selection = terminal.getSelection();
  return selection.includes('\n') ? '' : selection;
}

export function createTerminalFindEngine(terminal: Pick<Terminal, 'getSelection' | 'focus'>, addon: SearchAddonLike, decorations: () => SearchDecorations): TerminalFindEngine {
  let query: FindQuery | null = null;
  let status: FindStatus = NO_MATCHES;
  const listeners = new Set<(status: FindStatus) => void>();
  // New output moves the matches (the add-on searches again on its own): the count follows.
  const results = addon.onDidChangeResults?.(({ resultIndex, resultCount }) => {
    status = { total: resultCount, active: resultIndex, limited: resultCount >= HIGHLIGHT_LIMIT };
    if (query) for (const listener of [...listeners]) listener(status);
  });

  return {
    search(next) {
      const previous = query;
      query = next;
      status = NO_MATCHES;
      if (!next) {
        addon.clearDecorations();
        return status;
      }
      // The add-on keeps its marks when only an option changes (it notes the new options before it
      // compares them): clearing them makes it search again.
      if (previous && !sameOptions(previous, next)) addon.clearDecorations();
      // Incremental: while typing, the current match stays where it still matches.
      addon.findNext(next.query, { ...searchOptions(next, decorations), incremental: true });
      return status;
    },
    step(direction) {
      if (!query) return status;
      if (direction > 0) addon.findNext(query.query, searchOptions(query, decorations));
      else addon.findPrevious(query.query, searchOptions(query, decorations));
      return status;
    },
    seed: () => oneLineSelection(terminal),
    onChange(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    restoreFocus() {
      terminal.focus();
    },
    dispose() {
      results?.dispose();
      listeners.clear();
    },
  };
}

export interface TerminalFind {
  controller: FindController;
  dispose(): void;
}

/** The find bar of a terminal, in `container` (the terminal's own element). */
export function mountTerminalFind(container: HTMLElement, terminal: Pick<Terminal, 'getSelection' | 'focus'>, addon: SearchAddonLike, decorations: () => SearchDecorations): TerminalFind {
  const engine = createTerminalFindEngine(terminal, addon, decorations);
  const controller = createFindController(engine);
  const host = document.createElement('div');
  host.className = 'terminal-find-host';
  container.appendChild(host);
  mountIsland(host, <FindWidget controller={controller} label="Find in terminal" />, { sync: true });
  return {
    controller,
    dispose() {
      controller.dispose();
      engine.dispose();
      unmountIsland(host);
      host.remove();
    },
  };
}
