// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Run the queue" and "Run one item": the work of the plan, the todos and the issues, in the order picked.
import type { Lists } from '@axiboard/shared/factory-queue-lists';
import { DEFAULT_FOLDER, FOLDER_LABEL, LEVEL_FIELD, TRUST_BUTTON, moveKey } from '@axiboard/shared/factory-queue-lists';
import { LEVEL_LABELS } from '@axiboard/shared/factory-labels';
import { RUN_TEXT } from '@axiboard/shared/factory-run-text';
import { enqueueRequest, folderChoices, keysToRun, levelChoices, loadedOf, queueBody, startPicked, trustRequest, type QueueRow } from '@axiboard/shared/factory-queue-rows';
import type { FullState } from '@axiboard/shared/factory-run-view';
import type { FactoryLevel, FactorySource } from '@axiboard/shared/factory-types';
import type { FactoryWorkItemDto } from '@axiboard/shared/remote/dto-factory';
import { useState, type ReactNode } from 'react';
import { accepted, attempt } from '../../ui/attempt';
import type { KeyBinding } from '../../ui/contract';
import { useKeys, useLoaded, useShell, type Shell } from '../../ui/hooks';
import { List, type ListRow } from '../../ui/list';
import { Message } from '../../ui/state';
import { Tabs } from '../../ui/tabs';
import { send } from './send';

export interface QueueProps {
  readonly projectId: string;
  readonly state: FullState;
  readonly focused: boolean;
  /** One item only. */
  readonly one: boolean;
  readonly onBack: () => void;
}

const TABS: readonly { id: FactorySource; title: string }[] = [
  { id: 'plan', title: 'Plan' },
  { id: 'todo', title: 'Todos' },
  { id: 'issue', title: 'Issues' },
];

function useItems(projectId: string, source: FactorySource) {
  return useLoaded<FactoryWorkItemDto[]>(`work:${projectId}:${source}`, async (link) => accepted(await link.request('get-factory-work-items', projectId, source)), ['factory-changed']);
}

function useWork(projectId: string) {
  const plan = useItems(projectId, 'plan');
  const todo = useItems(projectId, 'todo');
  const issue = useItems(projectId, 'issue');
  const loaded = { plan, todo, issue };
  const lists: Lists<FactoryWorkItemDto> = Object.fromEntries(Object.entries(loaded).map(([source, one]) => [source, loadedOf({ data: one.data, error: one.error ? new Error(one.error) : null })]));
  return { loaded, lists };
}

/** What is picked, in the order it will run: what is marked first. */
function usePicks(state: FullState, one: boolean) {
  const [order, setOrder] = useState<readonly string[]>(() => [...startPicked(state)]);
  const added = (was: readonly string[], key: string): string[] => (one ? [key] : [...was, key]);
  const toggle = (key: string): void => setOrder((was) => (was.includes(key) ? was.filter((other) => other !== key) : added(was, key)));
  const shift = (key: string, by: -1 | 1): void => setOrder((was) => moveKey(was, key, by));
  return { order, picked: new Set(order), toggle, shift };
}

interface Chosen {
  readonly level: FactoryLevel;
  readonly folder: string;
}

/** A box for an item: its place in the run when picked, a dash when a job has it already. */
function markOf(row: QueueRow, at: number): string {
  if (row.jobStage) return '[-]';
  return row.checked ? `[${at}]` : '[ ]';
}

function toneOfRow(row: QueueRow): 'warning' | 'muted' | undefined {
  if (row.warnings.length) return 'warning';
  return row.jobStage ? 'muted' : undefined;
}

function rowOf(row: QueueRow, at: number): ListRow {
  const facts = [row.meta, row.jobStage ? `${row.jobTitle}: ${row.jobStage}` : null, ...row.warnings].filter(Boolean);
  return { mark: markOf(row, at), title: row.title, detail: facts.join(' · '), tone: toneOfRow(row) };
}

type Choosing = { chosen: Chosen; set: (next: Chosen) => void };

async function chooseLevel({ dialogs }: Shell, { state }: QueueProps, { chosen, set }: Choosing): Promise<void> {
  const choices = levelChoices(state.level);
  const picked = await dialogs.pick({ title: LEVEL_FIELD, choices: choices.map(({ key, label }) => ({ id: key, title: label })), initial: chosen.level });
  const level = choices.find((one) => one.key === picked)?.key;
  if (level) set({ ...chosen, level });
}

async function chooseFolder({ dialogs }: Shell, { state }: QueueProps, { chosen, set }: Choosing): Promise<void> {
  const choices = folderChoices(state.folders).map(({ key, label }) => ({ id: key, title: label }));
  const folder = await dialogs.pick({ title: FOLDER_LABEL, choices, initial: chosen.folder });
  if (folder !== null) set({ ...chosen, folder });
}

async function start(shell: Shell, { projectId, state, one, onBack }: QueueProps, { lists, order, picked, chosen }: { lists: Lists<FactoryWorkItemDto>; order: readonly string[]; picked: ReadonlySet<string>; chosen: Chosen }): Promise<void> {
  const keys = keysToRun(lists, { picked, order, jobs: state.jobs, one });
  if (!keys.length) {
    shell.dialogs.notice('Nothing is picked: press space on an item.', 'error');
    return;
  }
  await send(shell.link, projectId, enqueueRequest(keys, chosen.level, chosen.folder));
  onBack();
}

function queueKeys(shell: Shell, props: QueueProps, on: { work: ReturnType<typeof useWork>; picks: ReturnType<typeof usePicks>; choice: Choosing; row: QueueRow | undefined }): KeyBinding[] {
  const { work, picks, choice, row } = on;
  const run = (job: () => Promise<unknown>) => (): void => void attempt(shell.dialogs, job);
  const keys: KeyBinding[] = [
    { key: 'escape', label: 'jobs', run: props.onBack },
    { key: 'return', label: 'run', run: run(() => start(shell, props, { lists: work.lists, order: picks.order, picked: picks.picked, chosen: choice.chosen })) },
    { key: 'l', label: 'level', run: run(() => chooseLevel(shell, props, choice)) },
    { key: 'd', label: 'folder', run: run(() => chooseFolder(shell, props, choice)) },
  ];
  if (!row) return keys;
  if (!row.jobStage) keys.push({ key: 'space', label: 'pick', run: () => picks.toggle(row.key) });
  if (row.checked && !props.one) keys.push({ key: 'shift+up', label: 'earlier', run: () => picks.shift(row.key, -1) }, { key: 'shift+down', label: 'later', run: () => picks.shift(row.key, 1) });
  const bot = row.trust;
  if (bot) keys.push({ key: 't', label: TRUST_BUTTON.toLowerCase(), run: run(() => send(shell.link, props.projectId, trustRequest(bot))) });
  return keys;
}

export function QueueScreen(props: QueueProps): ReactNode {
  const { projectId, state, focused, one } = props;
  const shell = useShell();
  const work = useWork(projectId);
  const picks = usePicks(state, one);
  const [tab, setTab] = useState<FactorySource>('plan');
  const [selected, setSelected] = useState<string | null>(null);
  const [chosen, set] = useState<Chosen>({ level: state.level, folder: '' });
  const change = (id: string): void => {
    for (const one of TABS) if (one.id === id) setTab(one.id);
  };
  const body = queueBody(tab, work.lists[tab], { filter: '', picked: picks.picked, jobs: state.jobs });
  const rows = body.kind === 'rows' ? body.rows : [];
  useKeys(focused, queueKeys(shell, props, { work, picks, choice: { chosen, set }, row: rows.find((one) => one.key === selected) }));
  return (
    <box flexDirection="column" flexGrow={1}>
      <Message text={`${one ? RUN_TEXT.one : RUN_TEXT.queue} · ${LEVEL_LABELS[chosen.level]} · ${chosen.folder || DEFAULT_FOLDER}`} tone="accent" />
      <Tabs tabs={TABS} active={tab} onChange={change} focused={focused} />
      {body.kind === 'note' ? <Message text={body.text} tone={body.error ? 'danger' : 'muted'} /> : null}
      <List items={rows} keyOf={(row) => row.key} row={(row) => rowOf(row, picks.order.indexOf(row.key) + 1)} focused={focused} onSelect={(row) => setSelected(row.key)} />
    </box>
  );
}
