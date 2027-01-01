// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's merge queue: turning it on and off, what it does now, the commits its sessions sent and the program's own
// dashboard. The words are the desktop's (@axiboard/shared/merge-queue-text).
import { useState, type ReactNode } from 'react';
import { approvalText, AUTO_FIXER, headline, isUnreadable, landingText, mainFolderText, pendingOf, turnOffQuestion } from '@axiboard/shared/merge-queue-text';
import type { MergeQueueStateDto, QueueItem } from '@axiboard/shared/remote/dto-merge-queue';
import type { ViewProps } from '../../ui/contract';
import { useKeys, useShell } from '../../ui/hooks';
import { Message, State } from '../../ui/kit';
import { usePages } from '../forges/hooks';
import { useRoleLine } from '../landing/roles';
import { PageStack } from '../forges/pages';
import { Dashboard } from './dashboard';
import { useQueue, useQueueChanges, type Queue } from './queue-data';
import { Entries, EntryLog } from './queue-entries';
import { QueueGate } from './queue-gate';
import { projectOf } from '../../ui/target';

type Page = { readonly name: 'queue' } | { readonly name: 'log'; readonly item: QueueItem };

function Status({ state }: Readonly<{ state: MergeQueueStateDto }>): ReactNode {
  const landing = landingText(state);
  const pending = state.drain === 'awaiting-approval' ? pendingOf(state.items) : null;
  return (
    <>
      <Message text={`Merge queue of ${state.repository ?? ''}`} tone="text" />
      <Message text={headline(state)} tone="text" />
      {landing === null ? null : <Message text={landing} />}
      {pending ? <Message text={approvalText(pending)} tone="warning" /> : null}
      {state.problem ? <Message text={state.problem} tone="danger" /> : null}
      {state.mainFolder ? <Message text={mainFolderText(state.mainFolder)} /> : null}
      <Message text={`${AUTO_FIXER}: ${state.autoFixer ? 'on' : 'off'}`} />
    </>
  );
}

interface Asked {
  readonly projectId: string;
  readonly state: MergeQueueStateDto;
  readonly queue: Queue;
  readonly focused: boolean;
  readonly dashboard: () => void;
}

/** What the buttons of the desktop's tab do, as keys. */
function useQueueKeys({ projectId, state, queue, focused, dashboard }: Asked, fixer: () => void): void {
  const { dialogs, link } = useShell();
  const approve = async (): Promise<void> => {
    const pending = pendingOf(state.items);
    if (await dialogs.confirm({ title: `Approve and land on ${state.target ?? ''}`, text: approvalText(pending), yes: 'Approve', danger: true, allows: true })) await queue.act({ op: 'approve', entryIds: pending.map((item) => item.id) }, 'Approved.');
  };
  const turnOff = async (): Promise<void> => {
    if (!(await dialogs.confirm({ title: 'Turn off', text: turnOffQuestion(state), yes: 'Turn off', danger: true }))) return;
    await queue.change.send(() => link.request('deactivate-merge-queue', projectId), 'The merge queue is off.', 'It was not turned off.');
  };
  const pause = (): Promise<boolean> => queue.act({ op: state.paused ? 'resume' : 'pause' }, state.paused ? 'Resumed.' : 'Paused.');
  useKeys(focused, [
    ...(state.drain === 'awaiting-approval' ? [{ key: 'a', label: 'approve', run: () => void approve() }] : []),
    ...(state.drain === 'stopped' ? [{ key: 't', label: 'try again', run: () => void queue.act({ op: 'resume' }, 'Trying again.') }] : []),
    ...(isUnreadable(state) ? [] : [{ key: 'space', label: state.paused ? 'resume' : 'pause', run: () => void pause() }]),
    ...(state.ownEngine ? [] : [{ key: 'd', label: 'dashboard', run: dashboard }]),
    ...(link.has('set-agent-project-role') ? [{ key: 'i', label: 'fixer agent', run: fixer }] : []),
    { key: 'f', label: 'auto fixer', run: () => void queue.act({ op: 'auto-fixer', on: !state.autoFixer }, 'Saved.') },
    { key: 'x', label: 'turn off', run: () => void turnOff() },
  ]);
}

function Enabled(props: Readonly<Asked & { onLog: (item: QueueItem) => void }>): ReactNode {
  const { projectId, state, queue, focused, onLog } = props;
  const fixer = useRoleLine({ projectId, role: 'fixer', title: 'Fixer › Agent', none: 'A plain session' });
  useQueueKeys(props, fixer.pick);
  return (
    <>
      <Status state={state} />
      {fixer.text ? <Message text={fixer.text} /> : null}
      <Entries projectId={projectId} state={state} queue={queue} focused={focused} onLog={onLog} />
    </>
  );
}

function QueuePage({ projectId, focused, onLog, onDashboard }: Readonly<{ projectId: string; focused: boolean; onLog: (item: QueueItem) => void; onDashboard: () => void }>): ReactNode {
  const read = useQueue(projectId);
  const queue = useQueueChanges(projectId, read.reload);
  const [warnings, setWarnings] = useState<readonly string[]>([]);
  useKeys(focused, [{ key: 'r', label: 'read again', run: read.reload }]);
  const turnedOn = (said: readonly string[]): void => {
    setWarnings(said);
    read.reload();
  };
  return (
    <State of={read}>
      {(state) =>
        state.enabled ? (
          <>
            {warnings.map((warning) => (
              <Message key={warning} text={warning} tone="warning" />
            ))}
            <Enabled projectId={projectId} state={state} queue={queue} focused={focused} onLog={onLog} dashboard={onDashboard} />
          </>
        ) : (
          <QueueGate projectId={projectId} state={state} focused={focused} onTurnedOn={turnedOn} />
        )
      }
    </State>
  );
}

export function QueueView({ target, focused }: ViewProps): ReactNode {
  const projectId = projectOf(target);
  const [watching, setWatching] = useState(false);
  const pages = usePages<Page>(() => [{ name: 'queue' }], focused && !watching);
  if (watching) return <Dashboard projectId={projectId} focused={focused} onClose={() => setWatching(false)} />;
  return (
    <PageStack pages={pages} focused={focused}>
      {(page, live) => (page.name === 'log' ? <EntryLog projectId={projectId} item={page.item} focused={live} /> : <QueuePage projectId={projectId} focused={live} onLog={(item) => pages.open({ name: 'log', item })} onDashboard={() => setWatching(true)} />)}
    </PageStack>
  );
}
