// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { pressLabel, pressText } from '@/activity/testing/press';
import MergePullRequestScreen from '@/app/pulls/merge';
import { MergeRequestDetail } from '@/components/gitlab/MergeRequestDetail';
import { FailureCard } from '@/components/merge-queue/FailureCard';
import { PullRequestDetail } from '@/components/pulls/PullRequestDetail';
import { Alert, type AlertButton } from 'react-native';

// The screens that merge ask the landing guard first, and work turned down there is offered as a trial.

const mockMayLand = jest.fn<(projectId: string, folder: string, commit: string) => Promise<boolean>>();
const mockMerge = jest.fn(async (..._args: unknown[]) => ({ ok: true }));
const mockEditMr = jest.fn(async (..._args: unknown[]) => ({ ok: true }));
const mockTrial = jest.fn<(request: object) => void>();
const mockBack = jest.fn();
let mockHead: Record<string, unknown> = {};

let mockChosen: ((options: object) => void) | null = null;
jest.mock('@/agents/quality/useLandingGuard', () => ({ useLandingGuard: () => mockMayLand }));
jest.mock('@/components/agents/away/SaveAsTrialButton', () => ({ SaveAsTrialButton: ({ request }: { request: object }) => (mockTrial(request), null) }));
jest.mock('@expo/vector-icons/Ionicons', () => 'Ionicons');
jest.mock('expo-clipboard', () => ({ setStringAsync: async () => true }));
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, router: { back: () => mockBack(), push: () => {} }, useLocalSearchParams: () => ({ projectId: 'p', folder: '/demo/shop', number: '7' }) }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@/store/connection', () => ({ useConnection: (pick: (state: object) => unknown) => pick({ status: { state: 'online' } }), useCapability: () => false, onComputerChange: () => () => {} }));
jest.mock('@/layout/size', () => ({ useAreaWidth: () => 400 }));
jest.mock('@/components/PullRefresh', () => ({ usePullRefresh: () => undefined }));
jest.mock('@/components/Sheet', () => ({ Sheet: () => null }));
jest.mock('@/components/TextPrompt', () => ({ TextPrompt: () => null }));
jest.mock('@/components/chat/ChatMarkdown', () => ({ ChatMarkdown: () => null }));
jest.mock('@/components/pulls/PullOverlap', () => ({ PullOverlap: () => null }));
jest.mock('@/components/git/DiffLines', () => ({ DiffLines: () => null }));
jest.mock('@/overview/gone-rows', () => ({ useGoneRow: () => {} }));

// GitHub
jest.mock('@/pulls/model', () => ({
  ...jest.requireActual<object>('@/pulls/model'),
  mergeBlock: () => null,
  mergeWarnings: () => [],
  badges: () => [],
  detailCounts: () => ({}),
  prStatus: () => 'closed',
}));
jest.mock('@/pulls/queries', () => ({
  useOpenPullRequests: () => ({ data: { items: [{ number: 7, title: 'Fix the total', headOid: 'f'.repeat(40), head: 'fix', base: 'main' }], repo: { defaultMethod: 'MERGE', mergeMethods: ['MERGE'], deleteBranchOnMerge: false } }, refetch: () => {} }),
  runPullRequestAction: (...args: unknown[]) => mockMerge(...args),
  setPullNotice: () => {},
  usePullNotice: () => null,
  useConversation: () => ({ data: { pages: [{ pr: mockHead, items: [], threads: [], timeline: [] }] } }),
  useCommits: () => ({}),
  useChecks: () => ({}),
  useViewed: () => ({}),
}));
jest.mock('@/components/pulls/PullRequestFiles', () => ({ PullRequestFiles: () => null, CommitFiles: () => null }));
jest.mock('@/components/pulls/PullRequestWebPage', () => ({ openInAppBrowser: () => {} }));

// GitLab
jest.mock('@/gitlab/queries', () => ({
  useMergeRequestPart: (_ref: unknown, _iid: number, part: string) => ({
    data: part === 'overview' ? { ok: true, part, head: mockHead, approvals: null, timeline: { items: [], truncated: false, error: null }, me: 'me' } : undefined,
    refetch: () => {},
  }),
  useGitlabNotice: () => null,
  setGitlabNotice: () => {},
  editMergeRequest: (...args: unknown[]) => mockEditMr(...args),
  reloadGitlab: () => {},
}));
jest.mock('@/components/project/useStartOnItem', () => ({ useStartOnItem: () => ({ start: null, sheet: null }) }));
jest.mock('@/components/actions/parts', () => ({ actionStyles: {}, NoticeBar: () => null }));
jest.mock('@/components/gitlab/MergeSheet', () => ({ MergeSheet: ({ onMerge }: { onMerge: (options: object) => void }) => ((mockChosen = onMerge), null) }));
jest.mock('@/components/gitlab/MergeRequestSide', () => ({ MergeRequestSide: () => null }));
jest.mock('@/components/gitlab/parts', () => ({ s: {}, GitlabLink: () => null, Loading: () => null, MrIcon: () => null, Pills: () => null, StatusIcon: () => null, openGitlabPage: () => {}, openPipeline: () => {}, openWrite: () => {} }));
jest.mock('@/merge-queue/queries', () => ({ readQueueLog: async () => ({ text: '' }) }));
jest.mock('@/projects/open-session', () => ({ useOpenSession: () => () => {} }));
jest.mock('@/components/merge-queue/QueueRows', () => ({ SentBy: () => null }));

let buttons: AlertButton[] = [];
beforeEach(() => {
  buttons = [];
  [mockMayLand, mockMerge, mockEditMr, mockTrial, mockBack].forEach((mock) => mock.mockClear());
  jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, given) => void (buttons = given ?? []));
});

async function show(element: React.ReactElement) {
  const renderer = createRoot();
  await act(async () => renderer.render(element));
  return renderer;
}
const confirm = async (label: string) => {
  const button = buttons.find((one) => one.text === label)!;
  await act(async () => button.onPress!());
};

describe('merging a pull request', () => {
  it.each([
    [false, 0],
    [true, 1],
  ])('asks the guard for the commit on screen, and merges only on %s', async (lets, merges) => {
    mockMayLand.mockResolvedValue(lets);
    const screen = await show(<MergePullRequestScreen />);
    await act(async () => void (await pressText(screen, 'Merge')));
    expect(mockMayLand).not.toHaveBeenCalled();
    await confirm('Merge');
    expect(mockMayLand).toHaveBeenCalledWith('p', '/demo/shop', 'f'.repeat(40));
    expect(mockMerge).toHaveBeenCalledTimes(merges);
    expect(mockBack).toHaveBeenCalledTimes(merges);
    await act(async () => screen.unmount());
  });
});

const mergeRequest = {
  iid: 12,
  title: 'Fix',
  state: 'opened',
  draft: false,
  sha: 'a'.repeat(40),
  sourceBranch: 'fix',
  targetBranch: 'main',
  labels: [],
  assignees: [],
  reviewers: [],
  author: { id: 1, username: 'ann', name: 'ann', avatar: null },
  mergeability: { code: 'mergeable', text: 'Ready', tone: 'ok' },
  pipeline: null,
  hasConflicts: false,
  canMerge: true,
  description: '',
  blockingDiscussionsResolved: true,
};

describe('merging a merge request', () => {
  it.each([
    [false, 0],
    [true, 1],
  ])('asks the guard for the commit on screen, and merges only on %s', async (lets, merges) => {
    mockHead = mergeRequest;
    mockMayLand.mockResolvedValue(lets);
    const screen = await show(<MergeRequestDetail gitlabRef={{ projectId: 'p', folder: '/demo/shop', remote: undefined }} iid={12} />);
    await act(async () => void (await pressText(screen, 'Merge')));
    expect(mockMayLand).not.toHaveBeenCalled();
    await act(async () => {
      mockChosen?.({ squash: false, removeSourceBranch: false });
    });
    expect(mockMayLand).toHaveBeenCalledWith('p', '/demo/shop', 'a'.repeat(40));
    expect(mockEditMr).toHaveBeenCalledTimes(merges);
    await act(async () => screen.unmount());
  });
});

describe('work turned down, offered as a trial', () => {
  const pullRef = { projectId: 'p', folder: '/demo/shop', remote: undefined, number: 7 };

  it('is offered on a closed pull request with its commit and base', async () => {
    mockHead = {
      state: 'CLOSED',
      headOid: 'c'.repeat(40),
      base: 'main',
      head: 'fix',
      number: 7,
      title: 'Fix',
      author: 'me',
      createdAt: null,
      can: {},
      body: '',
      reviewers: [],
      assignees: [],
      labels: [],
      projects: [],
      participants: [],
      issues: [],
      reactions: [],
      milestone: null,
      checks: null,
      mergeable: null,
      reviewThreads: [],
    };
    const screen = await show(<PullRequestDetail pullRef={pullRef} />);
    expect(mockTrial).toHaveBeenLastCalledWith({ projectId: 'p', folder: '/demo/shop', head: 'c'.repeat(40), base: 'main', title: 'Fix the total' });
    await act(async () => screen.unmount());
  });

  const item = { id: 'e1', title: 'feat: cart', branch: 'feat/cart', failure: { reason: 'check-failed', summary: '', gate: 'check', failedTest: '', files: [], hasLog: false, retry: false }, sessionId: null };
  const card = (folder: string | null) => <FailureCard item={item as never} project={{ id: 'p', root: '/demo/shop' } as never} folder={folder} now={0} busy={false} act={() => {}} withdraw={() => {}} />;

  it("sends the queue's repository for a rejected commit, not the project's root", async () => {
    const screen = await show(card('/demo/shop/api'));
    expect(mockTrial).toHaveBeenLastCalledWith({ projectId: 'p', folder: '/demo/shop/api', head: 'feat/cart', title: 'feat: cart' });
    await act(async () => screen.unmount());
  });

  it('offers none while the repository of the queue is not known', async () => {
    const screen = await show(card(null));
    expect(mockTrial).not.toHaveBeenCalled();
    await pressLabel(screen, 'Withdraw feat: cart');
    await act(async () => screen.unmount());
  });
});
