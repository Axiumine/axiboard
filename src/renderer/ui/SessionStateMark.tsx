// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session is doing, first on the second line of its row: a dot and a word, which follow it by themselves.
import type { ReactElement } from 'react';
import { ROW_STATE_WORDS, type RowState } from '../../../shared/src/session-state-word';
import { useSessionStatusVersion } from '../state/session-status';

/** What the projects' helpers call a session's activity (sessionActivity), as the row says it. */
const STATES: Readonly<Record<string, RowState>> = { attention: 'attention', running: 'working', subagent: 'working', awaiting: 'awaiting', ready: 'ready', idle: 'idle' };

/** The state a row shows for what its session is doing; none of them is a session that does not run. */
export const rowStateOf = (activity: string): RowState => STATES[activity] ?? 'stopped';

/** The dots say more than the word: whose work it is, and that nobody has read the answer. */
const TITLES: Readonly<Record<string, string>> = { subagent: 'A subagent is working', ready: 'Finished, not read yet' };

/** `activityOf` is asked at each draw: the session may have moved on since its row was made. */
export function SessionStateMark({ activityOf }: Readonly<{ activityOf: () => string }>): ReactElement {
  useSessionStatusVersion();
  const activity = activityOf();
  const state = rowStateOf(activity);
  return (
    <span className={`row-state is-${state}${activity === 'subagent' ? ' is-subagent' : ''}`} title={TITLES[activity] ?? ROW_STATE_WORDS[state]}>
      <span className="row-state-dot" />
      <span className="row-state-word">{ROW_STATE_WORDS[state]}</span>
    </span>
  );
}
