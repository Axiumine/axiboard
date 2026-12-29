// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A list of actions, and the detail of the one that is opened.
import { actionRow } from '@axiboard/shared/activity-rows';
import type { ActivityAction } from '@axiboard/shared/activity-types';
import { useState, type ReactNode } from 'react';
import { useKeys } from '../../ui/hooks';
import { List, type ListRow } from '../../ui/list';
import { Scroll } from '../../ui/scroll';
import { StyledLines } from '../../ui/styled-lines';
import { Message } from '../../ui/state';
import { detailLines } from './model';
import type { Actions } from './use-actions';

interface ListedProps {
  readonly from: Actions;
  readonly focused: boolean;
  /** What to say when no action matches. */
  readonly empty: string;
  /** In a search, which crosses sessions: the day, and the session each is of. */
  readonly withSession?: boolean;
  /** Opens the timeline of an action's session. */
  readonly onSession?: ((sessionId: string) => void) | undefined;
}

function rowOf(action: ActivityAction, session: string | undefined): ListRow {
  const row = actionRow(action);
  const when = [session === undefined ? '' : row.day, row.hour, row.duration, row.agent, session].filter(Boolean).join(' · ');
  const tone = row.state === 'error' ? 'danger' : row.state === 'ok' ? 'ok' : 'muted';
  return { title: `${row.tool}  ${row.target}`, detail: when, mark: row.glyph, tone };
}

function Detail({ action, title, focused, onBack, onSession }: { action: ActivityAction; title: string | undefined; focused: boolean; onBack: () => void; onSession: ListedProps['onSession'] }): ReactNode {
  useKeys(focused, [{ key: 'escape', label: 'back', run: onBack }, ...(onSession ? [{ key: 'o', label: 'timeline', run: () => onSession(action.sessionId) }] : [])]);
  return (
    <Scroll focused={focused}>
      <StyledLines lines={detailLines(action, title)} />
    </Scroll>
  );
}

export function ActionList({ from, focused, empty, withSession = false, onSession }: ListedProps): ReactNode {
  const [selected, setSelected] = useState<ActivityAction | null>(null);
  const [open, setOpen] = useState<ActivityAction | null>(null);
  useKeys(focused && !open, [...(from.more ? [{ key: 'n', label: 'more', run: from.loadMore }] : []), ...(onSession && selected ? [{ key: 'o', label: 'timeline', run: () => onSession(selected.sessionId) }] : [])]);
  if (open) return <Detail action={open} title={from.titles[open.sessionId]} focused={focused} onBack={() => setOpen(null)} onSession={onSession} />;
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} minHeight={1}>
      {from.error ? <Message text={`Error: ${from.error}`} tone="danger" /> : null}
      {from.loading && !from.data ? <Message text="Loading…" /> : null}
      <List items={from.actions} keyOf={(action) => String(action.id)} row={(action) => rowOf(action, withSession ? (from.titles[action.sessionId] ?? 'Session') : undefined)} focused={focused} onSelect={setSelected} onOpen={setOpen} empty={from.data ? empty : undefined} />
      {from.more ? <Message text="There are more: press n." /> : null}
    </box>
  );
}
