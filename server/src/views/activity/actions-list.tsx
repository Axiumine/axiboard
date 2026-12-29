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
  /** An action is open, or no longer: what is around takes no Escape meanwhile. */
  readonly onReading?: (reading: boolean) => void;
}

const TONES = { ok: 'ok', error: 'danger', stopped: 'muted', open: 'muted' } as const;

function rowOf(action: ActivityAction, session: string | undefined): ListRow {
  const row = actionRow(action);
  const when = [session === undefined ? '' : row.day, row.hour, row.duration, row.agent, session].filter(Boolean).join(' · ');
  return { title: `${row.tool}  ${row.target}`, detail: when, mark: row.glyph, tone: TONES[row.state] };
}

interface DetailProps {
  readonly action: ActivityAction;
  readonly title: string | undefined;
  readonly focused: boolean;
  readonly onBack: () => void;
  readonly onSession: ListedProps['onSession'];
}

function Detail({ action, title, focused, onBack, onSession }: DetailProps): ReactNode {
  useKeys(focused, [{ key: 'escape', label: 'back', run: onBack }, ...(onSession ? [{ key: 'o', label: 'timeline', run: () => onSession(action.sessionId) }] : [])]);
  return (
    <Scroll focused={focused}>
      <StyledLines lines={detailLines(action, title)} />
    </Scroll>
  );
}

/** What is said above and under the list: what failed, that it is being read, that there is more. */
function Above({ from }: { readonly from: Actions }): ReactNode {
  return (
    <>
      {from.error ? <Message text={`Error: ${from.error}`} tone="danger" /> : null}
      {from.loading && !from.data ? <Message text="Loading…" /> : null}
    </>
  );
}

function useListKeys({ from, focused, onSession }: ListedProps, selected: ActivityAction | null, isOpen: boolean): void {
  useKeys(focused && !isOpen, [...(from.more ? [{ key: 'n', label: 'more', run: from.loadMore }] : []), ...(onSession && selected ? [{ key: 'o', label: 'timeline', run: () => onSession(selected.sessionId) }] : [])]);
}

export function ActionList(props: ListedProps): ReactNode {
  const { from, focused, empty, withSession = false, onSession } = props;
  const [selected, setSelected] = useState<ActivityAction | null>(null);
  const [open, setOpen] = useState<ActivityAction | null>(null);
  useListKeys(props, selected, open !== null);
  const read = (action: ActivityAction | null): void => {
    setOpen(action);
    props.onReading?.(action !== null);
  };
  if (open) return <Detail action={open} title={from.titles[open.sessionId]} focused={focused} onBack={() => read(null)} onSession={onSession} />;
  const session = (action: ActivityAction): string | undefined => (withSession ? (from.titles[action.sessionId] ?? 'Session') : undefined);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} minHeight={1}>
      <Above from={from} />
      <List items={from.actions} keyOf={(action) => String(action.id)} row={(action) => rowOf(action, session(action))} focused={focused} onSelect={setSelected} onOpen={read} empty={from.data ? empty : undefined} />
      {from.more ? <Message text="There are more: press n." /> : null}
    </box>
  );
}
