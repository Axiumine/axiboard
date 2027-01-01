// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Run the queue" and "Run one item": the work of the plan, the todos and the issues, in the order picked.
import type { Lists } from '@axiboard/shared/factory-queue-lists';
import { DEFAULT_FOLDER, FOLDER_LABEL, LEVEL_FIELD, TRUST_BUTTON, TRY_AGAIN, issueFolderHint, moveKey, runLabel, trustQuestion } from '@axiboard/shared/factory-queue-lists';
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
import { plainText } from '../../ui/plain-text';
import { Message } from '../../ui/state';
import { Tabs } from '../../ui/tabs';
import { useTitleFilter, type TitleFilter } from './queue-filter';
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

/** What is picked, in the order it will run: what is marked first. One item alone starts with nothing picked. */
function usePicks(state: FullState, one: boolean) {
  const [order, setOrder] = useState<readonly string[]>(() => (one ? [] : [...startPicked(state)]));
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
  // An issue's title is written by whoever opened it.
  return { mark: markOf(row, at), title: plainText(row.title), detail: plainText(facts.join(' · ')), tone: toneOfRow(row) };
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

interface Run {
  readonly lists: Lists<FactoryWorkItemDto>;
  readonly order: readonly string[];
  readonly chosen: Chosen;
  /** The item under the cursor: the one "Run one item" takes when none is picked. */
  readonly row: QueueRow | undefined;
}

const titlesOf = (lists: Lists<FactoryWorkItemDto>): Map<string, string> => new Map(Object.values(lists).flatMap((list) => (list.status === 'ready' ? list.items.map((item): [string, string] => [item.key, item.title]) : [])));

/** What a run takes: what is picked, or for one item with nothing picked the one under the cursor. */
const underRun = ({ one }: QueueProps, order: readonly string[], row: QueueRow | undefined): readonly string[] => (one && !order.length && row && !row.jobStage ? [row.key] : order);

/** Runs what is picked, after it was read and agreed to: it starts work, which costs. */
async function start({ link, dialogs }: Shell, props: QueueProps, { lists, order, chosen, row }: Run): Promise<void> {
  const { projectId, state, one, onBack } = props;
  const under = underRun(props, order, row);
  const keys = keysToRun(lists, { picked: new Set(under), order: under, jobs: state.jobs, one });
  if (!keys.length) {
    dialogs.notice('Nothing is picked: press space on an item.', 'error');
    return;
  }
  const titles = titlesOf(lists);
  const text = keys.map((key) => `• ${plainText(String(titles.get(key)))}`).join('\n');
  if (!(await dialogs.confirm({ title: one ? RUN_TEXT.one : RUN_TEXT.queue, text, yes: runLabel(one, keys.length), danger: true, allows: true }))) return;
  await send(link, projectId, enqueueRequest(keys, chosen.level, chosen.folder));
  onBack();
}

/** A bot whose label starts work by itself from now on: asked first. */
async function trust({ link, dialogs }: Shell, projectId: string, bot: string): Promise<void> {
  if (await dialogs.confirm({ title: TRUST_BUTTON, text: trustQuestion(bot), yes: TRUST_BUTTON, danger: true, allows: true })) await send(link, projectId, trustRequest(bot));
}

interface Queue {
  readonly work: ReturnType<typeof useWork>;
  readonly picks: ReturnType<typeof usePicks>;
  readonly choice: Choosing;
  readonly row: QueueRow | undefined;
  readonly filter: TitleFilter;
  /** Reads again the list on screen, when it could not be read. */
  readonly retry: (() => void) | null;
}

function queueKeys(shell: Shell, props: QueueProps, on: Queue): KeyBinding[] {
  const { work, picks, choice, row, filter, retry } = on;
  // While the filter is written, enter keeps it and runs nothing.
  if (filter.writing) return [...filter.keys];
  const run = (job: () => Promise<unknown>) => (): void => void attempt(shell.dialogs, job);
  const keys: KeyBinding[] = [
    ...filter.keys,
    { key: 'return', label: 'run', run: run(() => start(shell, props, { lists: work.lists, order: picks.order, chosen: choice.chosen, row })) },
    { key: 'l', label: 'level', run: run(() => chooseLevel(shell, props, choice)) },
    { key: 'd', label: 'folder', run: run(() => chooseFolder(shell, props, choice)) },
  ];
  if (retry) keys.push({ key: 'r', label: TRY_AGAIN.toLowerCase(), run: retry });
  if (!row) return keys;
  if (!row.jobStage) keys.push({ key: 'space', label: 'pick', run: () => picks.toggle(row.key) });
  if (row.checked && !props.one) keys.push({ key: 'shift+up', label: 'earlier', run: () => picks.shift(row.key, -1) }, { key: 'shift+down', label: 'later', run: () => picks.shift(row.key, 1) });
  const bot = row.trust;
  if (bot) keys.push({ key: 't', label: TRUST_BUTTON.toLowerCase(), run: run(() => trust(shell, props.projectId, bot)) });
  return keys;
}

/** The level and folder of this run, and why a folder chosen would not do for what it takes. */
function Head({ props, chosen, keys }: Readonly<{ props: QueueProps; chosen: Chosen; keys: readonly string[] }>): ReactNode {
  const hint = issueFolderHint(chosen.folder, keys);
  return (
    <>
      <Message text={`${props.one ? RUN_TEXT.one : RUN_TEXT.queue} · ${LEVEL_LABELS[chosen.level]} · ${chosen.folder || DEFAULT_FOLDER}`} tone="accent" />
      {hint ? <Message text={hint} tone="warning" /> : null}
    </>
  );
}

export function QueueScreen(props: QueueProps): ReactNode {
  const { projectId, state, focused } = props;
  const shell = useShell();
  const work = useWork(projectId);
  const picks = usePicks(state, props.one);
  const [tab, setTab] = useState<FactorySource>('plan');
  const [selected, setSelected] = useState<string | null>(null);
  const [chosen, set] = useState<Chosen>({ level: state.level, folder: '' });
  const change = (id: string): void => {
    for (const one of TABS) if (one.id === id) setTab(one.id);
  };
  const filter = useTitleFilter(focused, props.onBack);
  const body = queueBody(tab, work.lists[tab], { filter: filter.text, picked: picks.picked, jobs: state.jobs });
  const rows = body.kind === 'rows' ? body.rows : [];
  const row = rows.find((one) => one.key === selected);
  const retry = body.kind === 'note' && body.retry ? work.loaded[tab].reload : null;
  useKeys(focused, queueKeys(shell, props, { work, picks, choice: { chosen, set }, row, filter, retry }));
  return (
    <box flexDirection="column" flexGrow={1}>
      <Head props={props} chosen={chosen} keys={underRun(props, picks.order, row)} />
      <Tabs tabs={TABS} active={tab} onChange={change} focused={focused && !filter.writing} />
      {filter.field}
      {body.kind === 'note' ? <Message text={body.text} tone={body.error ? 'danger' : 'muted'} /> : null}
      <List items={rows} keyOf={(one) => one.key} row={(one) => rowOf(one, picks.order.indexOf(one.key) + 1)} focused={focused} onSelect={(one) => setSelected(one.key)} />
    </box>
  );
}
