// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import type { WorkItem } from '../../../common/factory/types';
import { makeJob } from './factory.scenarios';
import { installApi, itemOf, restoreApi } from './panels.scenarios';
import { showQueuePicker } from './QueuePicker';
import type { QueuePickerOptions } from './QueuePicker';

afterEach(() => {
  // Escape closes every dialog a test left open (each one listens on the document).
  fireEvent.keyDown(document, { key: 'Escape' });
  restoreApi();
  document.body.innerHTML = '';
});

const PLAN = [itemOf({ source: 'plan', key: 'plan:a', id: 'a', title: 'Add export button' }), itemOf({ source: 'plan', key: 'plan:b', id: 'b', title: 'Dark theme' })];
const TODOS = [itemOf({ source: 'todo', key: 'todo:1', id: '1', title: 'Shortcut for chat' })];
const ISSUES = [
  itemOf({ source: 'issue', key: 'issue:14', id: '14', title: 'Dark mode for the diff', provenance: { trusted: true, author: 'owner', authorAssociation: 'OWNER' } }),
  itemOf({ source: 'issue', key: 'issue:15', id: '15', title: 'Crash on start', provenance: { trusted: false, author: 'stranger', authorAssociation: 'NONE' } }),
  itemOf({ source: 'issue', key: 'issue:16', id: '16', title: 'No author issue', provenance: { trusted: false } }),
  itemOf({ source: 'issue', key: 'issue:17', id: '17', title: 'Member issue', provenance: { trusted: false, author: 'mem', authorAssociation: 'MEMBER' } }),
];

function open(options: Partial<QueuePickerOptions> = {}, lists: Record<string, WorkItem[] | { error: string }> = {}) {
  const api = installApi({
    getFactoryWorkItems: vi.fn((_id: string, source: string) => Promise.resolve(lists[source] ?? ({ plan: PLAN, todo: TODOS, issue: ISSUES } as Record<string, WorkItem[]>)[source])),
    factoryAction: vi.fn().mockResolvedValue({ ok: true }),
  });
  showQueuePicker({ projectId: 'p1', mode: 'queue', marks: [], level: 'pr', folders: [], jobs: [], mergedCount: 10, ...options });
  return api;
}

const tab = (name: string): HTMLElement => screen.getByRole('tab', { name });
const run = (name: string | RegExp): HTMLButtonElement => screen.getByRole<HTMLButtonElement>('button', { name });

describe('the tabs', () => {
  test('Plan loads at once; the others when first shown, and only once', async () => {
    const api = open();
    expect(await screen.findByText('Add export button')).toBeInTheDocument();
    expect(api.getFactoryWorkItems).toHaveBeenCalledTimes(1);
    expect(api.getFactoryWorkItems).toHaveBeenCalledWith('p1', 'plan');
    fireEvent.click(tab('Todos'));
    expect(await screen.findByText('Shortcut for chat')).toBeInTheDocument();
    fireEvent.click(tab('Plan'));
    fireEvent.click(tab('Todos'));
    expect(api.getFactoryWorkItems).toHaveBeenCalledTimes(2);
    expect(tab('Todos').getAttribute('aria-selected')).toBe('true');
    expect(tab('Plan').getAttribute('aria-selected')).toBe('false');
  });

  test('shows a loading note while the list is on its way', async () => {
    let finish: (items: WorkItem[]) => void = () => {};
    const api = open();
    api.getFactoryWorkItems.mockReturnValue(new Promise<WorkItem[]>((resolve) => { finish = resolve; }));
    fireEvent.click(tab('Todos'));
    expect(screen.getByText('Loading...')).toBeInTheDocument();
    await act(async () => { finish(TODOS); await Promise.resolve(); });
    expect(await screen.findByText('Shortcut for chat')).toBeInTheDocument();
  });

  test('an empty issue list says there are no labeled issues', async () => {
    open({}, { issue: [], todo: [], plan: [] });
    expect(await screen.findByText('No plan items.')).toBeInTheDocument();
    fireEvent.click(tab('Todos'));
    expect(await screen.findByText('No open todos.')).toBeInTheDocument();
    fireEvent.click(tab('Issues'));
    expect(await screen.findByText('No open issues with the factory label.')).toBeInTheDocument();
  });

  test('a failed list shows its error and can be tried again', async () => {
    const api = open({}, { plan: { error: 'gh is not signed in' } });
    expect(await screen.findByText(/gh is not signed in/)).toBeInTheDocument();
    api.getFactoryWorkItems.mockResolvedValue(PLAN);
    fireEvent.click(screen.getByText('Try again'));
    expect(await screen.findByText('Add export button')).toBeInTheDocument();
  });

  test('a list that throws is a failed list', async () => {
    const api = open();
    api.getFactoryWorkItems.mockRejectedValue(new Error('IPC gone'));
    fireEvent.click(tab('Issues'));
    expect(await screen.findByText(/IPC gone/)).toBeInTheDocument();
  });
});

describe('a bot that labeled an issue', () => {
  const labeled = (key: string, title: string, labeledBy: string, trusted = false): WorkItem => itemOf({
    source: 'issue', key: `issue:${key}`, id: key, title, provenance: { trusted, author: 'someone', authorAssociation: 'OWNER', labeledBy },
  });
  const BOTS = [labeled('21', 'Error in production', 'sentry[bot]'), labeled('22', 'A person labeled it', 'alice'), labeled('23', 'Already trusted', 'renovate[bot]', true)];

  async function openIssues() {
    const api = open({}, { issue: BOTS });
    fireEvent.click(tab('Issues'));
    await screen.findByText('Error in production');
    return api;
  }

  test('is named, with a button to trust it only for a bot; a trusted labeler is not named', async () => {
    await openIssues();
    const rows = [...document.querySelectorAll<HTMLElement>('.fx-row')];
    expect(rows.map(row => [...row.querySelectorAll('.fx-row-warn')].map(warn => warn.textContent))).toEqual([['Labeled by sentry[bot]'], ['Labeled by alice'], []]);
    expect(screen.getAllByText('Trust this bot')).toHaveLength(1);
    expect(rows[0]?.contains(screen.getByText('Trust this bot'))).toBe(true);
  });

  test('Trust this bot asks first, then trusts the login and reads the issues again', async () => {
    const api = await openIssues();
    const { factoryAction } = api;
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    fireEvent.click(screen.getByText('Trust this bot'));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('Trust sentry[bot]?'));
    expect(factoryAction).not.toHaveBeenCalled();
    expect((document.querySelector('.fx-row input') as HTMLInputElement).checked).toBe(false);
    confirm.mockReturnValue(true);
    fireEvent.click(screen.getByText('Trust this bot'));
    await waitFor(() => expect(factoryAction).toHaveBeenCalledWith('p1', { op: 'trust-bot', login: 'sentry[bot]' }));
    await waitFor(() => expect(api.getFactoryWorkItems.mock.calls.filter(call => call[1] === 'issue')).toHaveLength(2));
    confirm.mockRestore();
  });

  test('a refusal shows the error and does not read the list again', async () => {
    const api = await openIssues();
    api.factoryAction.mockResolvedValue({ error: 'Not a bot login.' });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    fireEvent.click(screen.getByText('Trust this bot'));
    expect(await screen.findByText('Not a bot login.')).toBeInTheDocument();
    expect(api.getFactoryWorkItems.mock.calls.filter(call => call[1] === 'issue')).toHaveLength(1);
  });
});

describe('the rows', () => {
  test('an issue shows its number and author, and a stranger is flagged', async () => {
    open();
    fireEvent.click(tab('Issues'));
    await screen.findByText('Dark mode for the diff');
    const rows = [...document.querySelectorAll<HTMLElement>('.fx-row')];
    expect(rows.map(row => row.querySelector('.fx-row-meta')?.textContent)).toEqual(['#14 · @owner', '#15 · @stranger', '#16', '#17 · @mem']);
    expect(rows.map(row => row.querySelector('.fx-row-warn')?.textContent ?? null)).toEqual([null, 'outside author', 'outside author', null]);
  });

  test('the filter keeps the titles that match, and says when none does', async () => {
    open();
    await screen.findByText('Add export button');
    fireEvent.change(screen.getByLabelText('Filter'), { target: { value: 'DARK' } });
    expect(screen.queryByText('Add export button')).toBeNull();
    expect(screen.getByText('Dark theme')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Filter'), { target: { value: 'zzz' } });
    expect(screen.getByText('Nothing matches the filter.')).toBeInTheDocument();
  });
});

describe('picking', () => {
  test('marked keys start checked, and Run N counts them', async () => {
    open({ marks: ['plan:b'] });
    await screen.findByText('Dark theme');
    expect(screen.getByLabelText<HTMLInputElement>('Dark theme').checked).toBe(true);
    expect(screen.getByLabelText<HTMLInputElement>(/Add export button/).checked).toBe(false);
    expect(run('Run 1').disabled).toBe(false);
  });

  test('Run is off with nothing picked, and a box can be unticked', async () => {
    open();
    await screen.findByText('Dark theme');
    expect(run('Run 0').disabled).toBe(true);
    fireEvent.click(screen.getByLabelText('Dark theme'));
    expect(run('Run 1').disabled).toBe(false);
    fireEvent.click(screen.getByLabelText('Dark theme'));
    expect(run('Run 0').disabled).toBe(true);
  });

  test('Run enqueues the keys in the order shown, with the level of the run, and closes', async () => {
    const api = open({ marks: ['issue:14'] });
    await screen.findByText('Dark theme');
    fireEvent.click(tab('Todos'));
    fireEvent.click(await screen.findByLabelText('Shortcut for chat'));
    fireEvent.click(tab('Plan'));
    fireEvent.click(screen.getByLabelText('Dark theme'));
    fireEvent.click(screen.getByLabelText('Add export button'));
    fireEvent.change(screen.getByLabelText('Level for this run'), { target: { value: 'spec' } });
    fireEvent.click(run('Run 4'));
    await waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeNull());
    expect(api.factoryAction).toHaveBeenCalledWith('p1', { op: 'enqueue', keys: ['plan:a', 'plan:b', 'todo:1', 'issue:14'], level: 'spec' });
  });

  test('the level of the run starts at the project\'s', async () => {
    const api = open({ level: 'merge', marks: ['plan:a'] });
    await screen.findByText('Dark theme');
    expect(screen.getByLabelText<HTMLSelectElement>('Level for this run').value).toBe('merge');
    fireEvent.click(run('Run 1'));
    await waitFor(() => expect(api.factoryAction).toHaveBeenCalledWith('p1', { op: 'enqueue', keys: ['plan:a'], level: 'merge' }));
  });

  test('a refusal stays on screen with its error', async () => {
    const api = open({ marks: ['plan:a'] });
    api.factoryAction.mockResolvedValue({ error: 'Too many jobs.' });
    await screen.findByText('Dark theme');
    fireEvent.click(run('Run 1'));
    expect(await screen.findByText('Too many jobs.')).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});

describe('the folder', () => {
  test('no folder to choose from, no select', async () => {
    open({ marks: ['plan:a'] });
    await screen.findByText('Dark theme');
    expect(screen.queryByLabelText('Folder')).toBeNull();
  });

  test('the default folder is sent as no folder, a chosen one as folder', async () => {
    const api = open({ marks: ['plan:a'], folders: ['/work/app', '/work/docs'] });
    await screen.findByText('Dark theme');
    const select = screen.getByLabelText<HTMLSelectElement>('Folder');
    expect(select.value).toBe('');
    expect([...select.options].map(option => option.textContent)).toEqual(['Default folder', '/work/app', '/work/docs']);
    fireEvent.click(run('Run 1'));
    await waitFor(() => expect(api.factoryAction).toHaveBeenLastCalledWith('p1', { op: 'enqueue', keys: ['plan:a'], level: 'pr' }));
    document.body.innerHTML = '';
    const again = open({ marks: ['plan:a'], folders: ['/work/app', '/work/docs'] });
    await screen.findByText('Dark theme');
    fireEvent.change(screen.getByLabelText('Folder'), { target: { value: '/work/docs' } });
    fireEvent.click(run('Run 1'));
    await waitFor(() => expect(again.factoryAction).toHaveBeenCalledWith('p1', { op: 'enqueue', keys: ['plan:a'], level: 'pr', folder: '/work/docs' }));
  });
});

describe('the folder of an issue', () => {
  test('a folder chosen for a run that has an issue is said not to apply to it, and the default folder says nothing', async () => {
    open({ marks: ['issue:14', 'plan:a'], folders: ['/work/app', '/work/docs'] });
    await screen.findByText('Dark theme');
    expect(screen.queryByText(/An issue is built in the folder of its repository/)).toBeNull();
    fireEvent.change(screen.getByLabelText('Folder'), { target: { value: '/work/docs' } });
    expect(await screen.findByText(/An issue is built in the folder of its repository/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Folder'), { target: { value: '' } });
    expect(screen.queryByText(/An issue is built in the folder of its repository/)).toBeNull();
  });

  test('a chosen folder with no issue in the run says nothing', async () => {
    open({ marks: ['plan:a'], folders: ['/work/app', '/work/docs'] });
    await screen.findByText('Dark theme');
    fireEvent.change(screen.getByLabelText('Folder'), { target: { value: '/work/docs' } });
    expect(screen.queryByText(/An issue is built in the folder of its repository/)).toBeNull();
  });
});

describe('the order', () => {
  const order = (): string[] => within(screen.getByRole('list', { name: 'Run order' })).getAllByRole('listitem').map(row => row.querySelector('.fx-order-title')?.textContent ?? '');

  test('one item picked has nothing to order, and a single choice never does', async () => {
    open({ marks: ['plan:a'] });
    await screen.findByText('Dark theme');
    expect(screen.queryByRole('list', { name: 'Run order' })).toBeNull();
    document.body.innerHTML = '';
    open({ mode: 'one', marks: ['plan:a', 'plan:b'] });
    await screen.findByText('Dark theme');
    expect(screen.queryByRole('list', { name: 'Run order' })).toBeNull();
  });

  test('the buttons move an item up or down, the first cannot go up and the last cannot go down, and the order is sent', async () => {
    const api = open({ marks: ['plan:a', 'plan:b', 'todo:1'] });
    await screen.findByLabelText('Dark theme');
    await waitFor(() => expect(order()).toEqual(['Add export button', 'Dark theme', 'Shortcut for chat']));
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Move Add export button up' }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Move Shortcut for chat down' }).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Move Dark theme up' }));
    expect(order()).toEqual(['Dark theme', 'Add export button', 'Shortcut for chat']);
    fireEvent.click(screen.getByRole('button', { name: 'Move Dark theme down' }));
    fireEvent.click(screen.getByRole('button', { name: 'Move Dark theme down' }));
    expect(order()).toEqual(['Add export button', 'Shortcut for chat', 'Dark theme']);
    fireEvent.click(run('Run 3'));
    await waitFor(() => expect(api.factoryAction).toHaveBeenCalledWith('p1', { op: 'enqueue', keys: ['plan:a', 'todo:1', 'plan:b'], level: 'pr' }));
  });

  test('an item picked after the order was changed comes last, and a title read in another tab is shown', async () => {
    open({ marks: ['plan:a', 'plan:b'] });
    await screen.findByLabelText('Dark theme');
    fireEvent.click(screen.getByRole('button', { name: 'Move Dark theme up' }));
    fireEvent.click(tab('Todos'));
    fireEvent.click(await screen.findByLabelText('Shortcut for chat'));
    expect(order()).toEqual(['Dark theme', 'Add export button', 'Shortcut for chat']);
  });
});

describe('a mark whose item is gone', () => {
  test('is not counted, not shown and not sent: the queue starts with what still exists', async () => {
    const api = open({ marks: ['plan:gone', 'plan:b', 'todo:gone'] });
    await screen.findByLabelText('Dark theme');
    await waitFor(() => expect(api.getFactoryWorkItems).toHaveBeenCalledWith('p1', 'todo'));
    expect(screen.queryByRole('list', { name: 'Run order' })).toBeNull();
    await waitFor(() => expect(run('Run 1')).toBeEnabled());
    fireEvent.click(run('Run 1'));
    await waitFor(() => expect(api.factoryAction).toHaveBeenCalledWith('p1', { op: 'enqueue', keys: ['plan:b'], level: 'pr' }));
  });

  test('a mark of a source that was never read waits for its list, and the lists of the marks are read at once', async () => {
    const api = open({ marks: ['todo:1', 'issue:14', 'other:1'] });
    expect(run('Run 0')).toBeDisabled();
    await waitFor(() => expect(run('Run 2')).toBeEnabled());
    expect(api.getFactoryWorkItems.mock.calls.map(call => String(call[1])).sort((a, b) => a.localeCompare(b))).toEqual(['issue', 'plan', 'todo']);
  });

  test('one item: the marks that still exist count, and the first of them is the one picked', async () => {
    const api = open({ mode: 'one', marks: ['plan:gone', 'plan:b', 'plan:a'] });
    expect(await screen.findByLabelText<HTMLInputElement>('Add export button')).toBeChecked();
    expect(screen.getByLabelText<HTMLInputElement>('Dark theme')).not.toBeChecked();
    fireEvent.click(run('Run'));
    await waitFor(() => expect(api.factoryAction).toHaveBeenCalledWith('p1', { op: 'enqueue', keys: ['plan:a'], level: 'pr' }));
  });
});

describe('the level of a run', () => {
  const offered = (): string[] => screen.getAllByRole('option').map(option => option.textContent).filter(text => /spec|pull request|Merge/.test(text));

  test('goes no further than the project\'s autonomy allows', async () => {
    open({ level: 'spec', marks: ['plan:a'] });
    await screen.findByText('Dark theme');
    expect(offered()).toEqual(['Approve the spec first']);
    fireEvent.keyDown(document, { key: 'Escape' });
    open({ level: 'pr', marks: ['plan:a'] });
    await screen.findByText('Dark theme');
    expect(offered()).toEqual(['Approve the spec first', 'To the pull request']);
    fireEvent.keyDown(document, { key: 'Escape' });
    open({ level: 'merge', marks: ['plan:a'] });
    await screen.findByText('Dark theme');
    expect(offered()).toEqual(['Approve the spec first', 'To the pull request', 'Merge when approved']);
  });

  test('says nothing about merged jobs below merge', async () => {
    open({ level: 'pr', marks: ['plan:a'], mergedCount: 0 });
    await screen.findByText('Dark theme');
    expect(screen.queryByText(/After 10 merged jobs/)).toBeNull();
  });
});

describe('merging alone', () => {
  test('the level for the run cannot be merge before 10 merged jobs, and says so', async () => {
    open({ level: 'merge', marks: ['plan:a'], mergedCount: 3 });
    await screen.findByText('Dark theme');
    expect(screen.getByRole<HTMLOptionElement>('option', { name: 'Merge when approved' }).disabled).toBe(true);
    expect(screen.getByText('After 10 merged jobs (now 3).')).toBeInTheDocument();
  });

  test('from 10 merged jobs it is open', async () => {
    open({ level: 'merge', marks: ['plan:a'], mergedCount: 10 });
    await screen.findByText('Dark theme');
    expect(screen.getByRole<HTMLOptionElement>('option', { name: 'Merge when approved' }).disabled).toBe(false);
    expect(screen.queryByText(/After 10 merged jobs/)).toBeNull();
  });
});

describe('one item', () => {
  test('radios replace each other, and the button says Run', async () => {
    const api = open({ mode: 'one', marks: ['plan:a', 'plan:b'] });
    await screen.findByText('Dark theme');
    expect(screen.getByRole('dialog', { name: 'Run one item' })).toBeInTheDocument();
    expect(screen.getByLabelText<HTMLInputElement>(/Add export button/).type).toBe('radio');
    expect(screen.getByLabelText<HTMLInputElement>(/Add export button/).checked).toBe(true);
    expect(screen.getByLabelText<HTMLInputElement>('Dark theme').checked).toBe(false);
    fireEvent.click(screen.getByLabelText('Dark theme'));
    expect(screen.getByLabelText<HTMLInputElement>(/Add export button/).checked).toBe(false);
    fireEvent.click(screen.getByLabelText('Dark theme'));
    expect(screen.getByLabelText<HTMLInputElement>('Dark theme').checked).toBe(true);
    fireEvent.click(run('Run'));
    await waitFor(() => expect(api.factoryAction).toHaveBeenCalledWith('p1', { op: 'enqueue', keys: ['plan:b'], level: 'pr' }));
  });
});

describe('closing', () => {
  test('Escape and Cancel close, and Cmd+Enter runs', async () => {
    const api = open({ marks: ['plan:a'] });
    await screen.findByText('Dark theme');
    fireEvent.keyDown(document, { key: 'Enter', metaKey: true });
    await waitFor(() => expect(api.factoryAction).toHaveBeenCalledTimes(1));
    document.body.innerHTML = '';
    open();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    open();
    fireEvent.click(within(screen.getByRole('dialog')).getByText('Cancel'));
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  test('Cmd+Enter with nothing picked runs nothing', async () => {
    const api = open();
    await screen.findByText('Dark theme');
    fireEvent.keyDown(document, { key: 'Enter', ctrlKey: true });
    expect(api.factoryAction).not.toHaveBeenCalled();
  });
});

/** A work item of PLAN by position, known to be there. */
function planItem(index: number): WorkItem {
  const item = PLAN.find((_entry, at) => at === index);
  if (!item) throw new Error(`PLAN has no item ${index}`);
  return item;
}

describe('an item that already has a job', () => {
  test('shows the stage of a job that is not over, and its row cannot be picked; a finished job blocks nothing', async () => {
    const jobs = [
      makeJob({ id: 'a', stage: 'build', item: planItem(0) }),
      makeJob({ id: 'b', stage: 'merged', item: planItem(1) }),
    ];
    open({ jobs });
    await screen.findByText('Add export button');
    const blocked = screen.getByLabelText<HTMLInputElement>(/Add export button/);
    expect(blocked.disabled).toBe(true);
    expect(within(blocked.closest('label') as HTMLElement).getByText('Build')).toBeInTheDocument();
    const free = screen.getByLabelText<HTMLInputElement>('Dark theme');
    expect(free.disabled).toBe(false);
    expect(within(free.closest('label') as HTMLElement).queryByText('Merged')).toBeNull();
    fireEvent.click(blocked);
    expect(run('Run 0').disabled).toBe(true);
  });

  test('a marked item with a running job starts unpicked, and is not enqueued', async () => {
    const api = open({ marks: ['plan:a', 'plan:b'], jobs: [makeJob({ stage: 'spec', item: planItem(0) })] });
    await screen.findByText('Dark theme');
    expect(screen.getByLabelText<HTMLInputElement>(/Add export button/).checked).toBe(false);
    fireEvent.click(run('Run 1'));
    await waitFor(() => expect(api.factoryAction).toHaveBeenCalledWith('p1', { op: 'enqueue', keys: ['plan:b'], level: 'pr' }));
  });
});
