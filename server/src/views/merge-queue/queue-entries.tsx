// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The commits the project's sessions sent, by where they are: rejected, being checked, waiting and landed.
import { useState, type ReactNode } from 'react';
import { queueGroups, sinceText } from '@axiboard/shared/merge-queue-model';
import { TRIAL_WORDS } from '@axiboard/shared/agents-away-trials';
import { adviceText, checkText, fixText, rejectionText, waitText, WITHDRAW_QUESTION } from '@axiboard/shared/merge-queue-text';
import type { MergeQueueStateDto, QueueItem } from '@axiboard/shared/remote/dto-merge-queue';
import { useLoaded, useShell, type Shell } from '../../ui/hooks';
import { List, LogText, Message, State, type ListRow, type Tone } from '../../ui/kit';
import { menu, type MenuEntry } from '../forges/dialogs';
import { joined } from '../forges/text';
import { saveAsTrial } from '../agents/save-as-trial';
import { succeeded, type Queue } from './queue-data';
import { useSender } from './sender';

type Group = 'Rejected' | 'Being checked' | 'Waiting' | 'Landed';

interface Row {
  readonly group: Group;
  readonly item: QueueItem;
}

const LOOKS: Record<Group, { mark: string; tone: Tone }> = { Rejected: { mark: '✕', tone: 'danger' }, 'Being checked': { mark: '●', tone: 'warning' }, Waiting: { mark: '○', tone: 'muted' }, Landed: { mark: '✓', tone: 'ok' } };

function rowsOf(items: readonly QueueItem[]): Row[] {
  const { rejected, verifying, queued, landed } = queueGroups(items);
  const of = (group: Group, list: readonly QueueItem[]): Row[] => list.map((item) => ({ group, item }));
  return [...of('Rejected', rejected), ...of('Being checked', verifying), ...of('Waiting', queued), ...of('Landed', landed)];
}

/** Why a rejected commit was rejected, and what the user can do. */
function whyText(item: QueueItem): string[] {
  const { failure, fix } = item;
  if (!failure) return [];
  return [rejectionText(failure.reason), failure.failedTest ? `Failed test: ${failure.failedTest}` : '', failure.files.length ? `Files in conflict: ${failure.files.join(', ')}` : '', failure.summary, adviceText(item), fix ? fixText(fix) : ''].filter(Boolean);
}

export interface EntriesProps {
  readonly projectId: string;
  readonly state: MergeQueueStateDto;
  readonly queue: Queue;
  readonly focused: boolean;
  readonly onLog: (item: QueueItem) => void;
}

/** What a fixer of a rejected commit offers: the one at work, or one to start. */
function fixEntries(queue: Queue, { fix, id }: QueueItem, openSession: (sessionId: string) => void): (MenuEntry | false)[] {
  if (!fix) return [];
  const fixer = fix.sessionId;
  if (fixer) return [{ title: 'Open the fixer', run: () => openSession(fixer) }];
  return [{ title: 'Start a fixer', run: () => queue.act({ op: 'start-fixer', entryId: id }, 'A fixer is starting.') }];
}

function sessionEntries({ sessionId }: QueueItem, openSession: (sessionId: string) => void): MenuEntry[] {
  return sessionId ? [{ title: 'Open session', run: () => openSession(sessionId) }] : [];
}

/** "Save as a trial for…" of a rejected commit whose branch and repository are known. */
function trialEntries(shell: Shell, { projectId, state }: EntriesProps, { failure, branch, title }: QueueItem): MenuEntry[] {
  const folder = state.repository;
  if (!failure || !branch || !folder || !shell.link.has('draft-agent-trial')) return [];
  return [{ title: TRIAL_WORDS.saveAs, run: () => saveAsTrial(shell, { projectId, folder, head: branch, title }) }];
}

function useEntryMenu(props: EntriesProps): (row: Row) => Promise<void> {
  const { projectId, queue, onLog } = props;
  const shell = useShell();
  const { dialogs, navigation } = shell;
  const openSession = (sessionId: string): void => navigation.open('sessions.chat', { projectId, sessionId });
  const withdraw = async (item: QueueItem): Promise<void> => {
    if (await dialogs.confirm({ title: 'Withdraw', text: WITHDRAW_QUESTION, yes: 'Withdraw', danger: true })) await queue.act({ op: 'cancel', entryId: item.id }, 'Withdrawn.');
  };
  return async ({ group, item }) => {
    const entries = [
      !!item.failure?.hasLog && { title: 'Show the log', run: () => onLog(item) },
      ...fixEntries(queue, item, openSession),
      ...sessionEntries(item, openSession),
      !!item.failure?.retry && { title: 'Retry', run: () => queue.act({ op: 'retry', entryId: item.id }, 'It runs again.') },
      ...trialEntries(shell, props, item),
      (group === 'Waiting' || group === 'Rejected') && { title: 'Withdraw', run: () => withdraw(item) },
    ];
    if (entries.some(Boolean)) await menu(dialogs, item.title, entries);
    else dialogs.notice('Nothing can be done with it now.');
  };
}

export function Entries(props: EntriesProps): ReactNode {
  const { state, focused } = props;
  const [selected, setSelected] = useState<string>();
  const open = useEntryMenu(props);
  const sender = useSender();
  const rows = rowsOf(state.items);
  const current = rows.find((row) => row.item.id === selected) ?? rows[0];
  const row = ({ group, item }: Row): ListRow => ({ ...LOOKS[group], title: item.title, detail: joined(group, sender(item), sinceText(item, Date.now())) });
  const detail = current ? [...whyText(current.item), waitText(current.item, state.items) ?? ''].filter(Boolean) : [];
  return (
    <>
      {state.check ? checkText(state.check, state.items).map((line) => <Message key={line} text={line} />) : null}
      <List items={rows} keyOf={(one) => one.item.id} row={row} focused={focused} onSelect={(one) => setSelected(one.item.id)} onOpen={(one) => void open(one)} empty="Nothing in the queue." />
      {detail.map((line) => (
        <Message key={line} text={line} />
      ))}
    </>
  );
}

export function EntryLog({ projectId, item, focused }: Readonly<{ projectId: string; item: QueueItem; focused: boolean }>): ReactNode {
  const log = useLoaded(`queue-log ${item.id}`, async (link) => succeeded(await link.request('read-merge-queue-log', projectId, item.id)).text);
  return (
    <>
      <Message text={`Output of the check of ${item.title}`} tone="text" />
      <State of={log}>{(text) => <LogText text={text} focused={focused} />}</State>
    </>
  );
}
