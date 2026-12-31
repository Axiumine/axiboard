// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { Alert } from 'react-native';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';
import type { MergeQueueSetupDto, MergeQueueStateDto, QueueItem } from '@axiboard/shared/remote/dto-merge-queue';

import { pressText, textsOf } from '@/activity/testing/press';
import { QueueTab } from '@/components/project/tabs/QueueTab';
import type { Project } from '@/projects/model';

let mockSupported = true;
let mockSwitches = true;
let mockQuery: { data?: MergeQueueStateDto; isLoading?: boolean; error?: Error | null } = {};
const mockRequest = jest.fn<(method: string, params: unknown[]) => Promise<unknown>>();
const mockOpenSession = jest.fn<(sessionId: string) => void>();
let mockPull: () => unknown = () => undefined;
const mockRefetch = jest.fn<() => void>();
const mockInvalidate = jest.fn<(filter: unknown) => Promise<void>>(async () => {});
let mockReadQueue: () => unknown = () => undefined;
let mockSetup: { data?: MergeQueueSetupDto; error?: Error | null; isFetching?: boolean } = {};
let mockReadSetup: () => unknown = () => undefined;
const mockSetupAgain = jest.fn<() => void>();

jest.mock('@tanstack/react-query', () => ({
  useQuery: (options: { queryKey: unknown[]; queryFn: () => unknown }) => {
    // The agent of the fixer has its own reads, and no answer here.
    if (options.queryKey[0] === 'agent') return { data: undefined, refetch: (): void => {} };
    if (options.queryKey[0] === 'merge-queue-setup') {
      mockReadSetup = options.queryFn;
      return { ...mockSetup, refetch: mockSetupAgain };
    }
    mockReadQueue = options.queryFn;
    return { ...mockQuery, refetch: mockRefetch };
  },
}));
jest.mock('@expo/vector-icons/Ionicons', () => 'Ionicons');
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }));
jest.mock('@/remote/query', () => ({ queryClient: { invalidateQueries: (filter: unknown) => mockInvalidate(filter) } }));
jest.mock('@/store/connection', () => ({ useCapability: (method: string) => (method === 'activate-merge-queue' ? mockSwitches : mockSupported), useConnection: () => true }));
jest.mock('@/projects/queries', () => ({
  useMinute: () => 0,
  act: async (method: string, params: unknown[]) => mockRequest(method, params),
}));
jest.mock('@/projects/open-session', () => ({ useOpenSession: () => mockOpenSession }));
jest.mock('@/components/PullRefresh', () => ({
  usePullRefresh: (refresh: () => unknown) => {
    mockPull = refresh;
    return undefined;
  },
}));
// The live dashboard is a terminal in a web page, with tests of its own.
jest.mock('@/components/merge-queue/LiveDashboard', () => ({ LiveDashboardButton: () => null }));
jest.mock('@/components/project/useTabScroll', () => ({ useTabScroll: () => ({}) }));

const project = { id: 'p', sessions: [{ sessionId: 's1', name: 'Cart' }], tracks: [] } as unknown as Project;

const item = (id: string, more: Partial<QueueItem> = {}): QueueItem => ({
  id,
  title: `feat: ${id}`,
  state: 'queued',
  sender: 'api',
  sessionId: null,
  since: null,
  blockedBy: null,
  failure: null,
  ...more,
});
const failure = { reason: 'check-failed' as const, summary: 'the check failed', gate: 'check', failedTest: 'adds', files: ['src/a.js'], hasLog: true, retry: true };
const state = (more: Partial<MergeQueueStateDto> = {}): MergeQueueStateDto => ({
  enabled: true,
  unsupported: null,
  repository: 'shop',
  landing: 'approve',
  target: 'main',
  paused: false,
  drain: 'idle',
  problem: null,
  autoFixer: false,
  mainFolder: null,
  check: null,
  items: [],
  sharedWith: [],
  ...more,
});

const setup = (more: Partial<MergeQueueSetupDto['repositories'][number]> = {}): MergeQueueSetupDto => ({
  installed: true,
  installCommand: 'cargo install git-mq',
  integrationBranch: 'merge-queue',
  repositories: [{ root: '/work/shop', branch: 'main', check: 'npm test', gate: 'cd shop && npm test', ownConfig: null, noHooks: null, shared: null, ...more }],
});

type Renderer = ReturnType<typeof createRoot>;
type Fiber = { memoizedProps?: { onPress?: () => void }; return: Fiber | null };

let renderer: Renderer;
async function show() {
  renderer = createRoot();
  await act(async () => {
    renderer.render(<QueueTab project={project} />);
  });
}
const texts = () => textsOf(renderer);
const press = async (text: string) => {
  expect(await pressText(renderer, text)).toBe(true);
};

/** Taps what a screen reader calls `label`: the press handler is on the component above the host view. */
async function pressLabelled(label: string) {
  const node = renderer.container.queryAll((one) => one.props.accessibilityLabel === label)[0];
  let fiber = (node?.unstable_fiber ?? null) as Fiber | null;
  while (fiber && !fiber.memoizedProps?.onPress) fiber = fiber.return;
  const handler = fiber?.memoizedProps?.onPress;
  expect(handler).toBeDefined();
  await act(async () => {
    handler?.();
  });
}

beforeEach(() => {
  mockSupported = true;
  mockSwitches = true;
  mockQuery = { data: state() };
  mockSetup = {};
  mockSetupAgain.mockClear();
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

  it('says to update an older computer to turn a queue on or off, or why the computer cannot run one', async () => {
    mockSwitches = false;
    await show();
    expect(texts().join(' ')).toContain('To turn the queue off or change its automatic fixer from here, update Axiboard on the computer.');
    expect(texts()).not.toContain('Turn off');
    mockQuery = { data: state({ enabled: false }) };
    await show();
    expect(texts().join(' ')).toContain('To turn it on from here, update Axiboard on the computer');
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

  it('turns the automatic fixer on and off', async () => {
    await show();
    await press('Start a fixer by itself when nobody deals with a rejected commit (one at a time, two at most for a commit)');
    expect(mockRequest).toHaveBeenLastCalledWith('merge-queue-action', ['p', { op: 'auto-fixer', on: true }]);
  });

  it('turns the queue off only after the user confirms, with the commits that will not land', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    mockQuery = { data: state({ items: [item('b')] }) };
    await show();
    await press('Turn off');
    expect(mockRequest).not.toHaveBeenCalled();
    expect(alert.mock.calls[0]?.[1]).toContain('1 commit is waiting: it will not land.');
    await act(async () => {
      alert.mock.calls[0]?.[2]?.[1]?.onPress?.();
    });
    expect(mockRequest).toHaveBeenCalledWith('deactivate-merge-queue', ['p']);
    alert.mockRestore();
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
    await act(async () => {
      alert.mock.calls[0]?.[2]?.[1]?.onPress?.();
    });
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
    expect(mockRequest.mock.calls.map((call) => (call[1] as unknown[])[1])).toEqual([
      { op: 'start-fixer', entryId: 'x' },
      { op: 'retry', entryId: 'x' },
    ]);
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

describe('a queue that is off', () => {
  beforeEach(() => {
    mockQuery = { data: state({ enabled: false, repository: null }) };
  });

  it('reads what turning it on would meet, and says so while it does or when it cannot', async () => {
    await show();
    await mockReadSetup();
    expect(mockRequest).toHaveBeenCalledWith('get-merge-queue-setup', ['p']);
    expect(texts()).toContain("Looking at the project's repositories...");
    mockSetup = { error: new Error('git is not there.') };
    await show();
    expect(texts()).toContain('git is not there.');
    await press('Try again');
    expect(mockSetupAgain).toHaveBeenCalledTimes(1);
  });

  it('shows how to install the program the queue needs', async () => {
    mockSetup = { data: { ...setup(), installed: false } };
    await show();
    expect(texts()).toContain('cargo install git-mq');
    await press('Check again');
    expect(mockSetupAgain).toHaveBeenCalledTimes(1);
    expect(texts()).not.toContain('Turn on the merge queue');
  });

  it('is turned on with the way to land that was chosen, and shows the warnings until they are dismissed', async () => {
    mockSetup = { data: setup() };
    await show();
    for (const text of ['Each batch is checked on the computer with this command:', 'cd shop && npm test', 'How commits land', 'Before you turn it on']) expect(texts()).toContain(text);
    await press('Check, then wait for your yes before landing on main');
    mockRequest.mockResolvedValueOnce({ ok: true, repository: '/work/shop', warnings: ['It has hooks of its own.'] });
    await press('Turn on the merge queue');
    expect(mockRequest).toHaveBeenCalledWith('activate-merge-queue', ['p', { repository: '/work/shop', landing: 'approve' }]);
    expect(mockInvalidate).toHaveBeenCalledWith({ queryKey: ['merge-queue', 'p'] });
    mockQuery = { data: state() };
    await act(async () => {
      renderer.render(<QueueTab project={{ ...project }} />);
    });
    expect(texts()).toContain('It has hooks of its own.');
    await press('Dismiss');
    expect(texts()).not.toContain('It has hooks of its own.');
  });

  it('keeps the choices and shows why when the computer refuses', async () => {
    mockSetup = { data: setup() };
    await show();
    mockRequest.mockRejectedValueOnce(new Error('This repository is not there any more.'));
    await press('Turn on the merge queue');
    expect(texts()).toContain('This repository is not there any more.');
    expect(texts()).toContain('Turn on the merge queue');
  });

  it('lands as the projects that share the repository chose, and says who they are', async () => {
    mockSetup = { data: setup({ shared: { projects: ['Site'], landing: 'integration' } }) };
    await show();
    expect(texts().join(' ')).toContain('The queue of this repository is on for Site');
    await press('Turn on the merge queue');
    expect(mockRequest).toHaveBeenCalledWith('activate-merge-queue', ['p', { repository: '/work/shop', landing: 'integration' }]);
  });

  it('cannot be turned on with no check, no known branch or no repository', async () => {
    for (const [more, why] of [
      [{ check: '', gate: '' }, 'No command that checks this repository was found.'],
      [{ branch: null }, 'The default branch of origin is not known.'],
    ] as const) {
      mockSetup = { data: setup(more) };
      await show();
      expect(texts().join(' ')).toContain(why);
      expect(await pressText(renderer, 'Turn on the merge queue')).toBe(false);
    }
    mockSetup = { data: { ...setup(), repositories: [] } };
    await show();
    expect(texts().join(' ')).toContain('No folder of this project is in a git repository');
  });

  it('is turned on for the repository chosen when the project has more', async () => {
    const [first] = setup().repositories;
    mockSetup = { data: { ...setup(), repositories: [first!, { ...first!, root: '/work/site', ownConfig: '[gate]' }] } };
    await show();
    await pressLabelled('Repository: shop');
    await press('site');
    expect(texts()).toContain('[gate]');
    await press('Turn on the merge queue');
    expect(mockRequest).toHaveBeenCalledWith('activate-merge-queue', ['p', { repository: '/work/site', landing: 'direct' }]);
  });
});
