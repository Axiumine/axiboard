// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a find bar (FindWidget) searches: an engine over a terminal, a chat or
// the message viewer. The bar owns the query and its options; the engine marks
// the matches, moves between them and says how many there are.

/** What is searched for, with the bar's options. */
export interface FindQuery {
  query: string;
  isRegex: boolean;
  matchCase: boolean;
  wholeWord: boolean;
}

/** The options of the bar's buttons. */
export type FindOption = 'matchCase' | 'wholeWord' | 'isRegex';

/** How many matches there are and which one is current (-1: none). */
export interface FindStatus {
  total: number;
  active: number;
  /** More matches than the engine counts: `total` is a lower bound. */
  limited?: boolean;
}

export interface FindEngine {
  /** Mark the matches of `query` and go to the one the engine starts from; null takes the marks away. */
  search(query: FindQuery | null): FindStatus;
  /** The next (1) or previous (-1) match, round the ends. */
  step(direction: 1 | -1): FindStatus;
  /** The selected text (one line) the bar starts with, '' for none. */
  seed(): string;
  /** Matches that change on their own (new output, new messages): the latest status. */
  onChange?(listener: (status: FindStatus) => void): () => void;
  /** The bar closed: the focus goes back to what is searched. */
  restoreFocus(): void;
}

export const NO_MATCHES: FindStatus = { total: 0, active: -1 };
