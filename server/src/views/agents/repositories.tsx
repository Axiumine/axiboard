// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Agents & Squads › From your repositories, as the desktop's: what the .axiboard-team folder of each repository has, how
// each one is beside the user's own, and what can be done with it. It reads the disk only while it is on screen.
import { actionsOf, foundText, isWaiting, kindName, placeText, shownRepositories, stateText, stoppedText, REPOSITORY_WORDS, type RepositoryAgents, type RepositoryItem, type RowAction } from '@axiboard/shared/agents-repository';
import { useState, type ReactNode } from 'react';
import { present } from '../../../../src/common/present';
import { attempt } from '../../ui/attempt';
import type { Dialogs, KeyBinding, Navigation } from '../../ui/contract';
import { useKeys, useLoaded, useShell, type Loaded } from '../../ui/hooks';
import { List, Message, type ListRow } from '../../ui/kit';
import type { Link } from '../../link/link';
import { nameText } from '../../ui/plain-text';
import { ask } from './data';
import { lookAt, readRepositories, shareInRepository } from './repository';

const EVENTS = ['agent-profiles-changed', 'agent-squads-changed'] as const;

/** One that is here and waits for the user's approval has its page to open too. */
type Action = RowAction | 'open';

const LABELS: Readonly<Record<Action, string>> = { open: 'Open its page', look: 'Look…', write: 'Write…', stop: 'Stop following' };
/** Stopping has no key: it is picked from the row's menu. */
const KEYS: Readonly<Record<Exclude<Action, 'stop'>, string>> = { open: 'o', look: 'l', write: 'w' };

interface Shared {
  readonly repository: RepositoryAgents;
  readonly item: RepositoryItem;
}

interface Row {
  readonly key: string;
  readonly list: ListRow;
  /** None for a line that only says something. */
  readonly on?: Shared;
}

const actionsFor = (item: RepositoryItem): readonly Action[] => [...(isWaiting(item) ? (['open'] as const) : []), ...actionsOf(item)];

function itemRow(repository: RepositoryAgents, item: RepositoryItem): Row {
  const waiting: Pick<ListRow, 'mark' | 'tone'> = isWaiting(item) ? { mark: '!', tone: 'warning' } : {};
  const list: ListRow = { title: nameText(`${item.name} · ${kindName(item.what)}`), detail: nameText(stateText(item)), indent: 1, ...waiting };
  return { key: `${item.what} ${item.id} ${repository.repository}`, list, on: { repository, item } };
}

function rowsOf(repositories: readonly RepositoryAgents[]): Row[] {
  return shownRepositories(repositories).flatMap((repository) => {
    const line = (key: string, list: ListRow): Row => ({ key: `${key} ${repository.repository}`, list });
    const problem = repository.problem ? [line('problem', { title: nameText(repository.problem), mark: '!', tone: 'warning', indent: 1 })] : [];
    const head = [line('name', { title: nameText(repository.name), tone: 'accent' }), line('place', { title: nameText(placeText(repository)), tone: 'muted', indent: 1 })];
    return [...head, ...problem, ...repository.items.map((item) => itemRow(repository, item))];
  });
}

interface Deps {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly navigation: Navigation;
  readonly reload: () => void;
}

async function stop({ link, dialogs, reload }: Deps, { repository, item }: Shared): Promise<void> {
  const { id, name } = present(item.here, 'the one that follows the file');
  await attempt(dialogs, async () => {
    await ask(link, 'stop-following-repository', item.what, id);
    dialogs.notice(nameText(stoppedText(name, repository.name)));
    reload();
  });
}

async function run(deps: Deps, action: Action, on: Shared): Promise<void> {
  const { repository, item } = on;
  if (action === 'look') {
    lookAt(deps.navigation, repository, item);
    return;
  }
  // Only what follows a file is opened, written or stops following it.
  const { id, name } = present(item.here, 'the one that follows the file');
  if (action === 'open') deps.navigation.open('agents.page', { focusOn: { id, tab: 'overview' } });
  else if (action === 'write') shareInRepository(deps.navigation, { what: item.what, id, name }, repository.repository);
  else await stop(deps, on);
}

async function menu(deps: Deps, on: Shared): Promise<void> {
  const actions = actionsFor(on.item);
  if (!actions.length) return;
  const picked = await deps.dialogs.pick({ title: nameText(on.item.name), choices: actions.map((id) => ({ id, title: LABELS[id] })) });
  const action = actions.find((one) => one === picked);
  if (action) await run(deps, action, on);
}

/** The keys of a row: what its menu has, but for stopping. */
function keysOf(deps: Deps, on: Shared): KeyBinding[] {
  return actionsFor(on.item).flatMap((action) => (action === 'stop' ? [] : [{ key: KEYS[action], label: LABELS[action], run: () => void run(deps, action, on) }]));
}

function Rows({ rows, focused, reload }: Readonly<{ rows: readonly Row[]; focused: boolean; reload: () => void }>): ReactNode {
  const { link, dialogs, navigation } = useShell();
  const [selected, select] = useState<string | null>(null);
  const deps: Deps = { link, dialogs, navigation, reload };
  const on = (selected === null ? rows.find((row) => row.on) : rows.find((row) => row.key === selected))?.on;
  const keys = on ? keysOf(deps, on) : [];
  useKeys(focused, keys);
  const open = (row: Row): void => {
    if (row.on) void menu(deps, row.on);
  };
  return <List items={rows} keyOf={(row) => row.key} row={(row) => row.list} skips={(row) => !row.on} focused={focused} selected={selected} onSelect={(row) => select(row.key)} onOpen={open} />;
}

function statusOf({ loading, data }: Loaded<RepositoryAgents[]>): string {
  if (loading) return REPOSITORY_WORDS.readingList;
  return data ? foundText(shownRepositories(data)) : '';
}

export function Repositories({ focused }: Readonly<{ focused: boolean }>): ReactNode {
  const read = useLoaded('agent-repositories', readRepositories, EVENTS);
  useKeys(focused, [{ key: 'r', label: REPOSITORY_WORDS.readAgain.toLowerCase(), run: read.reload }]);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      <Message text={REPOSITORY_WORDS.about} />
      <Message text={statusOf(read)} />
      {read.error ? <Message text={`${REPOSITORY_WORDS.unread} ${nameText(read.error)}`} tone="danger" /> : null}
      {read.data ? <Rows rows={rowsOf(read.data)} focused={focused} reload={read.reload} /> : null}
    </box>
  );
}
