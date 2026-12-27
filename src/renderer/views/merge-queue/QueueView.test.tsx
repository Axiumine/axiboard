// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { MergeQueueState, QueueFailure } from '../../../common/ipc/merge-queue-api';
import { installQueueApi, itemOf, project, removeQueueApi, settle, stateOf } from './merge-queue.scenarios';
import { QueueView } from './QueueView';
import { resetTabState } from '../factory/tab-state';

const h = vi.hoisted(() => ({ opened: vi.fn<(...args: unknown[]) => void>() }));
vi.mock('../activity/openers', () => ({ openStartedSession: h.opened }));
vi.mock('./Dashboard', () => ({
  Dashboard: ({ onClose }: { onClose: () => void }) => (
    <button type="button" onClick={onClose}>
      stub dashboard
    </button>
  ),
}));

const onChanged = vi.fn();
let confirmed = true;

beforeEach(() => {
  confirmed = true;
  vi.spyOn(window, 'confirm').mockImplementation(() => confirmed);
});
afterEach(() => {
  vi.restoreAllMocks();
  h.opened.mockClear();
  resetTabState();
  onChanged.mockClear();
  removeQueueApi();
});

const failure = (over: Partial<QueueFailure> = {}): QueueFailure => ({
  reason: 'check-failed',
  summary: 'the check failed',
  gate: 'check',
  failedTest: 'adds',
  files: [],
  hasLog: true,
  retry: true,
  ...over,
});

function show(over: Partial<MergeQueueState> = {}, apiOver: Record<string, unknown> = {}) {
  const installed = installQueueApi(apiOver);
  const view = render(<QueueView project={project} state={stateOf(over)} onChanged={onChanged} />);
  return { ...installed, view };
}

const button = (name: string | RegExp): HTMLButtonElement => screen.getByRole('button', { name });
const section = (name: string): HTMLElement => screen.getByRole('region', { name });

describe('the queue of a project', () => {
  test('lists what is checked, what waits and what landed, with who sent each and since when', () => {
    const items = [
      itemOf('a', { state: 'verifying', sessionId: 's1', since: Date.now() - 120_000 }),
      itemOf('b', { sender: null }),
      itemOf('c', { blockedBy: 'a' }),
      itemOf('f', { blockedBy: 'gone' }),
      itemOf('d', { state: 'landed', sender: 'first' }),
      itemOf('e', { state: 'landed', sessionId: 's2', sender: 'second' }),
    ];
    const check = { step: 'check', startedAt: 1, entries: ['a'], search: null };
    show({ items, check });
    expect(section('Being checked').textContent).toContain('Running "check" on 1 commit.');
    expect(section('Being checked').textContent).toContain('Fix login, 2m ago');
    expect(section('Waiting').textContent).toContain('a session');
    expect(section('Waiting').textContent).toContain('Waits behind a rejected commit: feat: a.');
    expect(
      within(section('Landed recently'))
        .getAllByRole('listitem')
        .map((row) => row.textContent),
    ).toEqual(['feat: esecond', 'feat: dfirst']);
    fireEvent.click(button('Fix login'));
    fireEvent.click(button('second'));
    expect(h.opened.mock.calls).toEqual([['s1'], ['s2']]);
    expect(screen.queryByRole('region', { name: 'Rejected' })).toBeNull();
    expect(section('Waiting').textContent).toContain('Waits behind a rejected commit: gone.');
  });

  test('a commit in verification shows before the batch is read', () => {
    show({ items: [itemOf('a', { state: 'verifying' })] });
    expect(section('Being checked').textContent).toContain('feat: a');
  });

  test('a request that fails is said', async () => {
    show({ items: [itemOf('a')] }, { mergeQueueAction: vi.fn(() => Promise.reject(new Error('no answer from the app'))) });
    fireEvent.click(button('Withdraw feat: a'));
    await settle();
    expect(document.body.textContent).toContain('no answer from the app');
  });

  test('a waiting commit is withdrawn after a yes', async () => {
    const { api } = show({ items: [itemOf('a')] });
    confirmed = false;
    fireEvent.click(button('Withdraw feat: a'));
    expect(api.mergeQueueAction).not.toHaveBeenCalled();
    confirmed = true;
    fireEvent.click(button('Withdraw feat: a'));
    await settle();
    expect(api.mergeQueueAction).toHaveBeenCalledWith('p1', { op: 'cancel', entryId: 'a' });
    expect(onChanged).toHaveBeenCalled();
  });

  test('a rejected commit says why, and can be opened, retried, withdrawn and its log read', async () => {
    const items = [itemOf('a', { state: 'rejected', sessionId: 's1', failure: failure() })];
    const { api } = show({ items });
    const card = section('Rejected');
    expect(card.textContent).toContain('The check failed with this commit.');
    expect(card.textContent).toContain('Failed test: adds');
    expect(card.textContent).toContain('the check failed');
    fireEvent.click(button('Open the session of feat: a'));
    expect(h.opened).toHaveBeenCalledWith('s1');
    fireEvent.click(button('Retry feat: a'));
    await settle();
    fireEvent.click(button('Withdraw feat: a'));
    await settle();
    expect(api.mergeQueueAction.mock.calls).toEqual([
      ['p1', { op: 'retry', entryId: 'a' }],
      ['p1', { op: 'cancel', entryId: 'a' }],
    ]);
    fireEvent.click(button('Show the log'));
    await settle();
    expect(screen.getByLabelText('Output of the check of feat: a').textContent).toBe('not ok 1 - adds');
    fireEvent.click(button('Hide the log'));
    expect(screen.queryByLabelText('Output of the check of feat: a')).toBeNull();
  });

  test('a conflict names its files; without a session or a log there is nothing to open', () => {
    const items = [itemOf('a', { state: 'rejected', failure: failure({ reason: 'conflict', summary: '', failedTest: null, files: ['a.txt', 'b.js'], hasLog: false }) })];
    show({ items });
    expect(section('Rejected').textContent).toContain('Files in conflict: a.txt, b.js');
    expect(screen.queryByRole('button', { name: /Open the session/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Show the log' })).toBeNull();
  });

  test.each([
    ['an answer', vi.fn().mockResolvedValue({ error: 'The log is not there any more.' })],
    ['a failed call', vi.fn().mockRejectedValue(new Error('The log is not there any more.'))],
  ])('a log that cannot be read says so, from %s', async (_what, readMergeQueueLog) => {
    show({ items: [itemOf('a', { state: 'rejected', failure: failure() })] }, { readMergeQueueLog });
    fireEvent.click(button('Show the log'));
    await settle();
    expect(screen.getByRole('alert').textContent).toBe('The log is not there any more.');
  });

  test('a commit nobody deals with offers a fixer; one that has one opens it', async () => {
    const rejected = { state: 'rejected' as const, failure: failure() };
    const items = [itemOf('a', { ...rejected, fix: { sessionId: null, offered: true } }), itemOf('b', { ...rejected, fix: { sessionId: 'f1', offered: false } })];
    const { api } = show({ items });
    expect(section('Rejected').textContent).toContain('Nobody is dealing with it.');
    expect(section('Rejected').textContent).toContain('A fixer session is working on it.');
    fireEvent.click(button('Start a fixer for feat: a'));
    await settle();
    fireEvent.click(button('Open the fixer of feat: b'));
    expect(h.opened).toHaveBeenCalledWith('f1');
    expect(api.mergeQueueAction).toHaveBeenCalledWith('p1', { op: 'start-fixer', entryId: 'a' });
  });

  test('the automatic fixer is off until it is checked, and can be unchecked', async () => {
    const { api, view } = show();
    const box = (): HTMLInputElement => screen.getByRole('checkbox', { name: /Start a fixer by itself/ });
    expect(box().checked).toBe(false);
    fireEvent.click(box());
    await settle();
    view.rerender(<QueueView project={project} state={stateOf({ autoFixer: true })} onChanged={onChanged} />);
    fireEvent.click(box());
    await settle();
    expect(api.mergeQueueAction.mock.calls.map((call): unknown => call[1])).toEqual([
      { op: 'auto-fixer', on: true },
      { op: 'auto-fixer', on: false },
    ]);
  });

  test('it pauses, resumes and is turned off after a yes', async () => {
    const { api, view } = show();
    fireEvent.click(button('Pause'));
    await settle();
    view.rerender(<QueueView project={project} state={stateOf({ paused: true })} onChanged={onChanged} />);
    fireEvent.click(button('Resume'));
    await settle();
    expect(api.mergeQueueAction.mock.calls.map((call): unknown => call[1])).toEqual([{ op: 'pause' }, { op: 'resume' }]);
    confirmed = false;
    fireEvent.click(button('Turn off'));
    expect(api.deactivateMergeQueue).not.toHaveBeenCalled();
    confirmed = true;
    fireEvent.click(button('Turn off'));
    await settle();
    expect(api.deactivateMergeQueue).toHaveBeenCalledWith('p1');
  });

  test('a push that waits is approved; a queue that gave up is tried again', async () => {
    const { api, view } = show({ drain: 'awaiting-approval', items: [itemOf('a'), itemOf('b', { state: 'landed' })] });
    expect(view.container.textContent).toContain('Waiting for your yes: feat: a.');
    fireEvent.click(button('Approve and land on main'));
    await settle();
    view.rerender(<QueueView project={project} state={stateOf({ drain: 'stopped', problem: 'origin refused the push', mainFolder: 'The main folder was not updated: it has changes.' })} onChanged={onChanged} />);
    expect(screen.getByRole('alert').textContent).toBe('origin refused the push');
    expect(screen.getByRole('note').textContent).toContain('The main folder was not updated: it has changes.');
    expect(screen.getByRole('status').textContent).toContain('gave up');
    fireEvent.click(button('Try again'));
    await settle();
    expect(api.mergeQueueAction.mock.calls.map((call): unknown => call[1])).toEqual([{ op: 'approve', entryIds: ['a'] }, { op: 'resume' }]);
  });

  test('an action that fails is said', async () => {
    show({}, { mergeQueueAction: vi.fn().mockResolvedValue({ error: 'The queue is being verified.' }) });
    fireEvent.click(button('Pause'));
    await settle();
    expect(screen.getByRole('alert').textContent).toBe('The queue is being verified.');
  });

  test('the engine of the app has no live dashboard', () => {
    const { view } = show();
    fireEvent.click(button('Live dashboard'));
    view.rerender(<QueueView project={project} state={stateOf({ ownEngine: true })} onChanged={onChanged} />);
    expect(screen.queryByRole('button', { name: /dashboard/ })).toBeNull();
  });

  test('the live dashboard is shown and closed', () => {
    show();
    fireEvent.click(button('Live dashboard'));
    expect(button('Live dashboard').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(button('stub dashboard'));
    expect(screen.queryByRole('button', { name: 'stub dashboard' })).toBeNull();
    fireEvent.click(button('Live dashboard'));
    fireEvent.click(button('Live dashboard'));
    expect(screen.queryByRole('button', { name: 'stub dashboard' })).toBeNull();
  });

  test('what turning it on warned of shows until it is dismissed', async () => {
    const { QueueGate } = await import('./QueueGate');
    installQueueApi({ activateMergeQueue: vi.fn().mockResolvedValue({ ok: true, repository: '/work/shop', warnings: ['It has hooks of its own.'] }) });
    const gate = render(<QueueGate project={project} state={stateOf({ enabled: false })} onChanged={onChanged} />);
    await settle();
    fireEvent.click(button('Turn on the merge queue'));
    await settle();
    gate.unmount();
    render(<QueueView project={{ ...project }} state={stateOf({ repository: null })} onChanged={onChanged} />);
    expect(screen.getByRole('note').textContent).toContain('It has hooks of its own.');
    fireEvent.click(button('Dismiss'));
    expect(screen.queryByRole('note')).toBeNull();
  });

  test('a sender in a track is named by its title', () => {
    const inTrack = { ...project, tracks: [{ id: 't', name: 'Track', sessions: [{ sessionId: 't1', name: 'Fix search' }] }] };
    installQueueApi();
    render(<QueueView project={inTrack} state={stateOf({ items: [itemOf('a', { sessionId: 't1', sender: 'lead' })] })} onChanged={onChanged} />);
    expect(button('Fix search')).toBeTruthy();
  });

  test('what turning it off means is said for waiting commits and for a shared repository', () => {
    const asked = vi.mocked(window.confirm);
    confirmed = false;
    const { view } = show({ items: [itemOf('a')] });
    fireEvent.click(button('Turn off'));
    expect(asked.mock.lastCall?.[0]).toContain('1 commit is waiting: it will not land.');
    view.rerender(<QueueView project={project} state={stateOf({ items: [itemOf('a'), itemOf('b')] })} onChanged={onChanged} />);
    fireEvent.click(button('Turn off'));
    expect(asked.mock.lastCall?.[0]).toContain('2 commits are waiting');
    view.rerender(<QueueView project={project} state={stateOf({ sharedWith: ['Other'], landing: 'approve' })} onChanged={onChanged} />);
    fireEvent.click(button('Turn off'));
    expect(asked.mock.lastCall?.[0]).toContain('The queue stays on for Other');
    expect(view.container.textContent).toContain('wait for your yes before they land on main. The queue is shared with Other.');
  });

  test('a queue that cannot be read has nothing to pause; an entry whose time passed has no Retry', () => {
    show({ target: null, problem: 'gone', items: [itemOf('a', { state: 'rejected', failure: failure({ retry: false }) })] });
    expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Retry feat: a' })).toBeNull();
    expect(section('Rejected').textContent).toContain('cannot be retried any more');
  });

  test('a redraw of the page keeps the open log and the failure of an action', async () => {
    const items = [itemOf('a', { state: 'rejected', failure: failure() })];
    const { view } = show({ items }, { mergeQueueAction: vi.fn().mockResolvedValue({ error: 'busy' }) });
    fireEvent.click(button('Show the log'));
    fireEvent.click(button('Retry feat: a'));
    await settle();
    view.unmount();
    render(<QueueView project={project} state={stateOf({ items })} onChanged={onChanged} />);
    expect(screen.getByLabelText('Output of the check of feat: a')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('busy');
    expect(button('Retry feat: a').id).toBe('mq-retry-a');
  });
});
