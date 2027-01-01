// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A list of actions, and the detail of the one that is opened. What it was aimed at can be copied, and an action of a
// session itself is shown in its conversation, where it happened; a subagent's is not there.
import { actionRow } from '@axiboard/shared/activity-rows';
import { formatSize } from '@axiboard/shared/activity-text';
import type { ActivityAction } from '@axiboard/shared/activity-types';
import { useState, type ReactNode } from 'react';
import { useCopy } from '../../ui/clipboard';
import type { KeyBinding } from '../../ui/contract';
import { useKeys, useShell } from '../../ui/hooks';
import { List, type ListRow } from '../../ui/list';
import { plainText } from '../../ui/plain-text';
import { Scroll } from '../../ui/scroll';
import { StyledLines } from '../../ui/styled-lines';
import { Message } from '../../ui/state';
import { VIEW_IDS } from '../links';
import { detailLines } from './model';

/** The actions a list shows, as a search reads them (use-actions.ts). */
export interface Listed {
  readonly actions: readonly ActivityAction[];
  readonly titles: Readonly<Record<string, string>>;
  readonly error: string | null;
  readonly loading: boolean;
  readonly data: object | undefined;
  /** Reads the next ones; null when there is no more. */
  readonly more: (() => void) | null;
}

interface ListedProps {
  readonly projectId: string;
  readonly from: Listed;
  readonly focused: boolean;
  /** What to say when no action matches. */
  readonly empty: string;
  /** In a search, which crosses sessions: the day, and the session each is of. */
  readonly withSession?: boolean;
  /** In the list of the largest outputs: how much each gave back. */
  readonly withSize?: boolean;
  /** Opens the timeline of an action's session. */
  readonly onSession?: ((sessionId: string) => void) | undefined;
  /** An action is open, or no longer: what is around takes no Escape meanwhile. */
  readonly onReading?: (reading: boolean) => void;
}

const TONES = { ok: 'ok', error: 'danger', stopped: 'muted', open: 'muted' } as const;

interface Said {
  readonly session: string | undefined;
  readonly withSize: boolean;
}

function rowOf(action: ActivityAction, { session, withSize }: Said): ListRow {
  const row = actionRow(action);
  const size = withSize && action.outputChars !== undefined ? formatSize(action.outputChars) : '';
  const when = [size, session === undefined ? '' : row.day, row.hour, row.duration, row.agent, session].filter(Boolean).join(' · ');
  return { title: plainText(`${row.tool}  ${row.target}`), detail: plainText(when), mark: row.glyph, tone: TONES[row.state] };
}

/** Copy the target, and show it in the conversation; in every list and in the detail of one. */
function useActionKeys(projectId: string): (action: ActivityAction | null) => KeyBinding[] {
  const { navigation } = useShell();
  const copy = useCopy();
  return (action) => {
    if (!action) return [];
    const { sessionId, callId, at, agent, target } = action;
    const show = (): void => navigation.open(VIEW_IDS.session, { projectId, sessionId, focusOn: { call: callId, at } });
    return [...(target ? [{ key: 'y', label: 'copy', run: () => copy(target) }] : []), ...(agent === null ? [{ key: 's', label: 'show', run: show }] : [])];
  };
}

interface DetailProps {
  readonly action: ActivityAction;
  readonly title: string | undefined;
  readonly focused: boolean;
  readonly keys: readonly KeyBinding[];
  readonly onBack: () => void;
  readonly onSession: ListedProps['onSession'];
}

function Detail({ action, title, focused, keys, onBack, onSession }: DetailProps): ReactNode {
  useKeys(focused, [{ key: 'escape', label: 'back', run: onBack }, ...keys, ...(onSession ? [{ key: 'o', label: 'timeline', run: () => onSession(action.sessionId) }] : [])]);
  return (
    <Scroll focused={focused}>
      <StyledLines lines={detailLines(action, title)} />
    </Scroll>
  );
}

/** What is said above and under the list: what failed, that it is being read, that there is more. */
function Above({ from }: { readonly from: Listed }): ReactNode {
  return (
    <>
      {from.error ? <Message text={`Error: ${from.error}`} tone="danger" /> : null}
      {from.loading && !from.data ? <Message text="Loading…" /> : null}
    </>
  );
}

function useListKeys({ from, focused, onSession }: ListedProps, selected: ActivityAction | null, keys: readonly KeyBinding[]): void {
  useKeys(focused, [...(from.more ? [{ key: 'n', label: 'more', run: from.more }] : []), ...keys, ...(onSession && selected ? [{ key: 'o', label: 'timeline', run: () => onSession(selected.sessionId) }] : [])]);
}

export function ActionList(props: ListedProps): ReactNode {
  const { from, focused, empty, withSession = false, withSize = false, onSession } = props;
  const [selected, setSelected] = useState<ActivityAction | null>(null);
  const [open, setOpen] = useState<ActivityAction | null>(null);
  const actionKeys = useActionKeys(props.projectId);
  useListKeys({ ...props, focused: focused && !open }, selected, actionKeys(selected));
  const read = (action: ActivityAction | null): void => {
    setOpen(action);
    props.onReading?.(action !== null);
  };
  if (open) return <Detail action={open} title={from.titles[open.sessionId]} focused={focused} keys={actionKeys(open)} onBack={() => read(null)} onSession={onSession} />;
  const session = (action: ActivityAction): string | undefined => (withSession ? (from.titles[action.sessionId] ?? 'Session') : undefined);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} minHeight={1}>
      <Above from={from} />
      <List items={from.actions} keyOf={(action) => String(action.id)} row={(action) => rowOf(action, { session: session(action), withSize })} focused={focused} onSelect={setSelected} onOpen={read} empty={from.data ? empty : undefined} />
      {from.more ? <Message text="There are more: press n." /> : null}
    </box>
  );
}
