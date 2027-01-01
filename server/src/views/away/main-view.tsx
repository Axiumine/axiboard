// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// While you are away: one list of four sections, read again when the unattended work changes. Enter opens the session of
// a row, and the keys change or take back what waits.
import { AWAY_WORDS } from '@axiboard/shared/agents-away-unattended';
import type { MorningRow, UnattendedState } from '@axiboard/shared/remote/dto-agents-unattended';
import { useState, type ReactNode } from 'react';
import type { KeyBinding, ViewProps } from '../../ui/contract';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { List, Message, State } from '../../ui/kit';
import { useLiveSessions } from '../../ui/live-sessions';
import { request } from '../agents/data';
import { isRunning } from '../sessions/list-model';
import { cancelItem, changeStart, stopWaiting, type Acting } from './actions';
import { awayRows, awayText, listRow, sessionOfRow, type AwayRow } from './model';

const CHANGED = ['unattended-changed'] as const;

/** Enter: the session of the row, as a terminal while it runs and else its last messages. */
function useOpen(): (row: AwayRow) => void {
  const { navigation, dialogs } = useShell();
  const sessions = useLiveSessions();
  return (row) => {
    const sessionId = sessionOfRow(row);
    if (sessionId) navigation.open(isRunning(sessions, sessionId) ? 'terminal.live' : 'sessions.chat', { sessionId });
    else dialogs.notice(awayText(row));
  };
}

function rowKeys(row: AwayRow | undefined, acting: Acting): KeyBinding[] {
  if (row?.kind === 'wait') return [{ key: 'w', label: 'stop waiting', run: () => void stopWaiting(acting, row.wait) }];
  if (row?.kind !== 'item' || row.item.status !== 'queued') return [];
  return [
    { key: 't', label: 'start time', run: () => void changeStart(acting, row.item) },
    { key: 'x', label: 'cancel', run: () => void cancelItem(acting, row.item) },
  ];
}

interface BodyProps {
  readonly state: UnattendedState;
  readonly summary: readonly MorningRow[];
  readonly focused: boolean;
  readonly acting: Acting;
}

function Body({ state, summary, focused, acting }: BodyProps): ReactNode {
  const open = useOpen();
  const [selected, setSelected] = useState<string | null>(null);
  const rows = awayRows(state, summary);
  const row = rows.find((one) => one.id === selected);
  useKeys(focused, rowKeys(row, acting));
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <List items={rows} keyOf={(one) => one.id} row={listRow} focused={focused} skips={(one) => one.kind === 'heading' || one.kind === 'empty'} onSelect={(one) => setSelected(one.id)} onOpen={open} />
      {row ? (
        // A long todo must not push the list off a small screen.
        <box maxHeight={6} flexShrink={0} overflow="hidden">
          <Message text={awayText(row)} />
        </box>
      ) : null}
    </box>
  );
}

export function AwayView({ focused }: ViewProps): ReactNode {
  const { link, dialogs, navigation } = useShell();
  const state = useLoaded('away', (engine) => request(engine, 'get-unattended-state'), CHANGED);
  const summary = useLoaded('away-summary', (engine) => request(engine, 'get-morning-summary'));
  const reload = (): void => {
    state.reload();
    summary.reload();
  };
  useKeys(focused, [
    // The key of "Hand over tonight" on the plan and on an agent's page.
    { key: 'h', label: AWAY_WORDS.handOver.toLowerCase(), run: () => navigation.open('away.hand-over', {}) },
    // The desktop's only place for them: Settings › CLIs › While you are away.
    { key: 'o', label: 'settings', run: () => navigation.open('settings.settings', { focusOn: { tab: 'agents', row: 'away:reserveDay' } }) },
    { key: 'r', label: 'read again', run: reload },
  ]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {summary.error ? <Message text={`Error: ${summary.error}`} tone="danger" /> : null}
      <State of={state}>{(data) => <Body state={data} summary={summary.data ?? []} focused={focused} acting={{ link, dialogs, reload }} />}</State>
    </box>
  );
}
