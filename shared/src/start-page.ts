// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Pick up where you left off" of the start page: which sessions it offers, and what each one waits for. The desktop's
// start page and Axiboard Server's are built on it.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

type StartState = 'attention' | 'ready' | 'busy' | 'awaiting' | 'open' | 'closed';
type StartAction = 'Answer' | 'Read' | 'Open' | 'Resume';

/** How many are offered. */
const START_SHOWN = 4;

const WORDS: Record<StartState, (when: string) => string> = {
  attention: () => 'waits for your answer',
  ready: (when) => `finished ${when}`,
  busy: () => 'working',
  awaiting: () => 'awaiting',
  open: (when) => `open, ${when}`,
  closed: (when) => `closed, ${when}`,
};

const ACTIONS: Record<StartState, StartAction> = { attention: 'Answer', ready: 'Read', busy: 'Open', awaiting: 'Open', open: 'Open', closed: 'Resume' };

/** What a row says of its session; `when` is the time of its last event, in words. */
const startSays = (state: StartState, when: string): string => WORDS[state](when);

/** A terminal that ended has nothing to resume: it is opened again. */
const startAction = (state: StartState, terminal: boolean): StartAction => (state === 'closed' && terminal ? 'Open' : ACTIONS[state]);

/** Those that wait for an answer first, then the latest ones. */
function latestFirst<S>(sessions: readonly S[], asks: (session: S) => boolean, timeOf: (session: S) => number): S[] {
  const waits = (session: S): number => (asks(session) ? 1 : 0);
  // Sorted on its own: the phone's engine has no toSorted.
  const ordered = [...sessions];
  ordered.sort((a, b) => waits(b) - waits(a) || timeOf(b) - timeOf(a));
  return ordered.slice(0, START_SHOWN);
}

export { startSays, startAction, latestFirst };
export type { StartState, StartAction };
