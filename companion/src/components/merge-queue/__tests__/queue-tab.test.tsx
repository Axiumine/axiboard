// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { Alert } from 'react-native';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';
import type { MergeQueueStateDto, QueueItem } from '@axiboard/shared/remote/dto-merge-queue';

import { pressText, textsOf } from '@/activity/testing/press';
import { QueueTab } from '@/components/project/tabs/QueueTab';
import type { Project } from '@/projects/model';

let mockSupported = true;
let mockQuery: { data?: MergeQueueStateDto; isLoading?: boolean; error?: Error | null } = {};
const mockRequest = jest.fn<(method: string, params: unknown[]) => Promise<unknown>>();
const mockOpenSession = jest.fn<(sessionId: string) => void>();
let mockPull: () => unknown = () => undefined;
const mockRefetch = jest.fn<() => void>();
const mockInvalidate = jest.fn<(filter: unknown) => Promise<void>>(async () => {});
let mockReadQueue: () => unknown = () => undefined;

jest.mock('@tanstack/react-query', () => ({
  useQuery: (options: { queryFn: () => unknown }) => {
    mockReadQueue = options.queryFn;
    return { ...mockQuery, refetch: mockRefetch };
  },
}));
jest.mock('@/remote/query', () => ({ queryClient: { invalidateQueries: (filter: unknown) => mockInvalidate(filter) } }));
jest.mock('@/store/connection', () => ({ useCapability: () => mockSupported, useConnection: () => true }));
jest.mock('@/projects/queries', () => ({
  useMinute: () => 0,
  act: async (method: string, params: unknown[]) => mockRequest(method, params),
}));
jest.mock('@/projects/open-session', () => ({ useOpenSession: () => mockOpenSession }));
jest.mock('@/components/PullRefresh', () => ({ usePullRefresh: (refresh: () => unknown) => { mockPull = refresh; return undefined; } }));
jest.mock('@/components/project/useTabScroll', () => ({ useTabScroll: () => ({}) }));

const project = { id: 'p', sessions: [{ sessionId: 's1', name: 'Cart' }], tracks: [] } as unknown as Project;

const item = (id: string, more: Partial<QueueItem> = {}): QueueItem => ({
  id, title: `feat: ${id}`, state: 'queued', sender: 'api', sessionId: null, since: null, blockedBy: null, failure: null, ...more,
});
const failure = { reason: 'check-failed' as const, summary: 'the check failed', gate: 'check', failedTest: 'adds', files: ['src/a.js'], hasLog: true, retry: true };
const state = (more: Partial<MergeQueueStateDto> = {}): MergeQueueStateDto => ({
  enabled: true, unsupported: null, repository: 'shop', landing: 'approve', target: 'main', paused: false, drain: 'idle',
  problem: null, autoFixer: false, mainFolder: null, check: null, items: [], sharedWith: [], ...more,
});

type Renderer = ReturnType<typeof createRoot>;
type Fiber = { memoizedProps?: { onPress?: () => void }; return: Fiber | null };

let renderer: Renderer;
async function show() {
  renderer = createRoot();
  await act(async () => { renderer.render(<QueueTab project={project} />); });
}
const texts = () => textsOf(renderer);
const press = async (text: string) => { expect(await pressText(renderer, text)).toBe(true); };

/** Taps what a screen reader calls `label`: the press handler is on the component above the host view. */
async function pressLabelled(label: string) {
  const node = renderer.container.queryAll((one) => one.props.accessibilityLabel === label)[0];
  let fiber = (node?.unstable_fiber ?? null) as Fiber | null;
  while (fiber && !fiber.memoizedProps?.onPress) fiber = fiber.return;
  const handler = fiber?.memoizedProps?.onPress;
  expect(handler).toBeDefined();
  await act(async () => { handler?.(); });
}

beforeEach(() => {
  mockSupported = true;
  mockQuery = { data: state() };
  mockRequest.mockReset();
  mockRequest.mockResolvedValue({ ok: true });
  mockOpenSession.mockClear();
  mockRefetch.mockClear();
  mockInvalidate.mockClear();
});

describe('the Queue tab', () => {
  it('asks the computer for the queue of its project, again with a pull', async () => {
    await show();
    await mockReadQueue();
    expect(mockRequest).toHaveBeenCalledWith('get-merge-queue', ['p']);
    mockPull();
    expect(mockRefetch).toHaveBeenCalled();
  });

  it('says to update a computer that does not offer the queue', async () => {
    mockSupported = false;
    await show();
    expect(texts().join(' ')).toContain('Update Axiboard on it');
  });

  it('shows the wait and then why the queue could not be read', async () => {
    mockQuery = { isLoading: true };
    await show();
    expect(renderer.container.queryAll((node) => node.type === 'ActivityIndicator')).toHaveLength(1);
    mockQuery = { error: new Error('There is no such project.') };
    await show();
    expect(texts()).toContain('There is no such project.');
  });

  it('says a queue that is off is turned on from the computer, or why the computer cannot run one', async () => {
    mockQuery = { data: state({ enabled: false }) };
    await show();
    expect(texts().join(' ')).toContain('Turn it on from the computer');
    expect(texts()).not.toContain('Pause');
    mockQuery = { data: state({ enabled: false, unsupported: 'Not on this system.' }) };
    await show();
    expect(texts()).toContain('Not on this system.');
  });

  it('pauses, resumes, approves a landing and tries a stopped queue again', async () => {
    mockQuery = { data: state({ drain: 'awaiting-approval', autoFixer: true, problem: 'slow', mainFolder: 'It has changes.', items: [item('a'), item('b', { state: 'landed' })], sharedWith: ['Other'] }) };
    await show();
    expect(texts()).toContain('slow');
    expect(texts().join(' ')).toContain('It is brought up by itself');
    expect(texts().join(' ')).toContain('A fixer starts by itself');
    // The yes names the commits it is for.
    expect(texts()).toContain('Waiting for your yes: feat: a.');
    expect(texts().join(' ')).toContain('The queue is shared with Other.');
    await press('Approve and land on main');
    await press('Pause');
    mockQuery = { data: state({ drain: 'stopped', paused: true, repository: null }) };
    await show();
    await press('Try again');
    await press('Resume');
    expect(mockRequest.mock.calls.map((call) => (call[1] as unknown[])[1])).toEqual([{ op: 'approve', entryIds: ['a'] }, { op: 'pause' }, { op: 'resume' }, { op: 'resume' }]);
    expect(mockInvalidate).toHaveBeenCalledWith({ queryKey: ['merge-queue', 'p'] });
  });

  it('offers neither a pause of a queue that cannot be read nor a retry whose time has passed', async () => {
    mockQuery = { data: state({ target: null, problem: 'gone', items: [item('x', { state: 'rejected', failure: { ...failure, retry: false } })] }) };
    await show();
    expect(texts().join(' ')).toContain('The queue cannot be read');
    expect(texts()).not.toContain('Pause');
    expect(texts()).not.toContain('Retry');
    expect(texts().join(' ')).toContain('It cannot be retried any more');
  });

  it('shows what the computer refused', async () => {
    mockRequest.mockRejectedValueOnce(new Error('The queue is being verified.'));
    await show();
    await press('Pause');
    expect(texts()).toContain('The queue is being verified.');
    mockRequest.mockRejectedValueOnce('plain');
    await press('Pause');
    expect(texts()).toContain('plain');
  });

  it('lists what is being checked, what waits and what landed, with the session that sent each', async () => {
    mockQuery = {
      data: state({
        check: { step: 'check', startedAt: 1, entries: ['a'], search: null },
        items: [item('a', { state: 'verifying', sessionId: 's1' }), item('b', { blockedBy: 'a', since: 1 }), item('c', { state: 'landed' })],
      }),
    };
    await show();
    for (const text of ['Running "check" on 1 commit.', 'feat: a', 'feat: b', 'feat: c', 'Waits behind a rejected commit: feat: a.']) expect(texts()).toContain(text);
    await pressLabelled('Show the session Cart');
    expect(mockOpenSession).toHaveBeenCalledWith('s1');
  });

  it('lists a commit being checked before the step of its check is known', async () => {
    mockQuery = { data: state({ items: [item('a', { state: 'verifying' })] }) };
    await show();
    expect(texts()).toContain('feat: a');
    expect(texts().join(' ')).not.toContain('Running');
  });

  it('withdraws only after the user confirms', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    mockQuery = { data: state({ items: [item('b')] }) };
    await show();
    await pressLabelled('Withdraw feat: b');
    expect(mockRequest).not.toHaveBeenCalled();
    await act(async () => { alert.mock.calls[0]?.[2]?.[1]?.onPress?.(); });
    expect(mockRequest).toHaveBeenCalledWith('merge-queue-action', ['p', { op: 'cancel', entryId: 'b' }]);
    alert.mockRestore();
  });

  it('shows a rejected commit with its reason, files and log, and what can be done with it', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    mockQuery = { data: state({ items: [item('x', { state: 'rejected', failure, sessionId: 's1', fix: { sessionId: null, offered: true } })] }) };
    await show();
    for (const text of ['The check failed with this commit.', 'the check failed', 'Nobody is dealing with it.']) expect(texts()).toContain(text);
    expect(texts().join(' ')).toContain('src/a.js');
    await press('Start a fixer');
    await press('Retry');
    await press('Open session');
    await press('Withdraw');
    expect(alert).toHaveBeenCalled();
    expect(mockOpenSession).toHaveBeenCalledWith('s1');
    expect(mockRequest.mock.calls.map((call) => (call[1] as unknown[])[1])).toEqual([{ op: 'start-fixer', entryId: 'x' }, { op: 'retry', entryId: 'x' }]);
    mockRequest.mockResolvedValueOnce({ text: 'FAIL adds' });
    await pressLabelled('Show the log of feat: x');
    expect(mockRequest).toHaveBeenLastCalledWith('read-merge-queue-log', ['p', 'x']);
    expect(texts()).toContain('FAIL adds');
    await pressLabelled('Hide the log of feat: x');
    expect(texts()).not.toContain('FAIL adds');
    mockRequest.mockRejectedValueOnce(new Error('The log is not there any more.'));
    await press('Show the log');
    expect(texts()).toContain('The log is not there any more.');
    await press('Hide the log');
    mockRequest.mockRejectedValueOnce('gone');
    await press('Show the log');
    expect(texts()).toContain('gone');
    alert.mockRestore();
  });

  it('opens the fixer at work instead of offering one', async () => {
    mockQuery = { data: state({ items: [item('x', { state: 'rejected', failure: { ...failure, failedTest: null, files: [], summary: '', hasLog: false }, fix: { sessionId: 's9', offered: false } })] }) };
    await show();
    expect(texts()).not.toContain('Start a fixer');
    expect(texts()).not.toContain('Show the log');
    expect(texts()).not.toContain('Open session');
    await press('Open the fixer');
    expect(mockOpenSession).toHaveBeenCalledWith('s9');
    mockQuery = { data: state({ items: [item('y', { state: 'rejected', failure })] }) };
    await show();
    expect(texts()).not.toContain('Start a fixer');
    expect(texts()).not.toContain('Nobody is dealing with it.');
  });
});
