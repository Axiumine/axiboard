// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { textsOf } from '@/activity/testing/press';
import type { MergeRequestAnswer, MergeRequestHead, MrApprovals, MrPerson } from '@/gitlab/model';
import { MergeRequestDetail } from '../MergeRequestDetail';

let mockAnswer: MergeRequestAnswer | undefined;
const mockOpened = jest.fn<(ref: unknown, iid: number, title: string) => void>();
const mockOverlap = jest.fn<(props: { forge: string; number: number; onOpen: (item: object) => void }) => null>(() => null);
const mockGone = jest.fn<(projectId: string, row: unknown, isGone: boolean) => void>();

jest.mock('@expo/vector-icons/Ionicons', () => 'Ionicons');
jest.mock('expo-clipboard', () => ({ setStringAsync: async () => true }));
jest.mock('expo-router', () => ({ Stack: { Screen: () => null }, router: {} }));
jest.mock('@/gitlab/queries', () => ({
  useMergeRequestPart: (_ref: unknown, _iid: number, part: string) => ({ data: part === 'overview' ? mockAnswer : undefined, isLoading: false, refetch: () => undefined }),
  useGitlabNotice: () => null,
}));
jest.mock('@/pulls/queries', () => ({ setPullDraft: () => undefined }));
jest.mock('@/overview/gone-rows', () => ({ useGoneRow: (projectId: string, row: unknown, isGone: boolean) => mockGone(projectId, row, isGone) }));
jest.mock('@/store/connection', () => ({ useConnection: () => true, useCapability: () => false }));
jest.mock('@/layout/size', () => ({ useAreaWidth: () => 400 }));
jest.mock('@/components/PullRefresh', () => ({ usePullRefresh: () => undefined }));
jest.mock('@/components/Sheet', () => ({ Sheet: () => null }));
jest.mock('@/components/TextPrompt', () => ({ TextPrompt: () => null }));
jest.mock('@/components/chat/ChatMarkdown', () => ({ ChatMarkdown: () => null }));
jest.mock('@/components/pulls/PullConflicts', () => ({ PullConflicts: () => null }));
jest.mock('@/components/pulls/PullOverlap', () => ({ PullOverlap: ({ forge, number, onOpen }: { forge: string; number: number; onOpen: (item: object) => void }) => mockOverlap({ forge, number, onOpen }) }));
jest.mock('@/components/git/DiffLines', () => ({ DiffLines: () => null }));
jest.mock('@/components/form', () => ({ Chips: () => null }));
jest.mock('@/components/actions/parts', () => ({ actionStyles: {}, NoticeBar: () => null }));
jest.mock('../MergeRequestSide', () => ({ MergeRequestSide: () => null }));
jest.mock('../parts', () => ({
  s: {},
  GitlabLink: () => null,
  Loading: () => null,
  MrIcon: () => null,
  Pills: () => null,
  StatusIcon: () => null,
  openGitlabPage: () => undefined,
  openMergeRequest: (ref: unknown, iid: number, title: string) => mockOpened(ref, iid, title),
  openPipeline: () => undefined,
  openWrite: () => undefined,
}));

const person = (id: number, username: string): MrPerson => ({ id, username, name: username, avatar: null });

const head = (extra: Partial<MergeRequestHead> = {}): MergeRequestHead => ({
  iid: 12,
  id: 90,
  title: 'Fix login',
  url: 'https://gitlab.example/acme/widgets/-/merge_requests/12',
  state: 'opened',
  draft: false,
  ref: 'acme/widgets!12',
  author: person(1, 'ann'),
  createdAt: null,
  updatedAt: null,
  mergedAt: null,
  closedAt: null,
  labels: [],
  assignees: [],
  reviewers: [],
  milestone: null,
  sourceBranch: 'fix',
  targetBranch: 'main',
  comments: 0,
  upvotes: 0,
  hasConflicts: false,
  mergeability: { code: 'mergeable', text: 'Ready to merge', tone: 'ok' },
  pipeline: null,
  approval: null,
  sha: 'a'.repeat(40),
  description: '',
  mergeWhenPipelineSucceeds: false,
  squash: false,
  removeSourceBranch: false,
  changesCount: 3,
  divergedCommits: 0,
  rebaseInProgress: false,
  mergeError: null,
  blockingDiscussionsResolved: true,
  locked: false,
  mergedBy: null,
  closedBy: null,
  canMerge: true,
  subscribed: false,
  sourceProjectId: 1,
  targetProjectId: 1,
  ...extra,
});

const approvals = (extra: Partial<MrApprovals>): MrApprovals => ({ approved: false, required: 0, left: 0, approvedBy: [], userHasApproved: false, userCanApprove: true, ...extra });

async function show(given: MrApprovals | null, of: Partial<MergeRequestHead> = {}): Promise<string[]> {
  mockAnswer = { ok: true, part: 'overview', head: head(of), approvals: given, timeline: { items: [], truncated: false, error: null }, me: 'cleo' };
  const renderer = createRoot();
  await act(async () => {
    renderer.render(<MergeRequestDetail gitlabRef={{ projectId: 'p', folder: '/work/widgets', remote: undefined }} iid={12} />);
  });
  const texts = textsOf(renderer);
  await act(async () => {
    renderer.unmount();
  });
  return texts.filter((text) => /approv/i.test(text) && text !== 'Approve');
}

beforeEach(() => {
  mockGone.mockClear();
  mockOverlap.mockClear();
});

describe('the page of a merge request', () => {
  it('says Approved only when somebody approved it', async () => {
    const ann = person(1, 'ann');
    const bob = person(2, 'bob');
    // GitLab calls approved one that needs no approval.
    expect(await show(approvals({ approved: true }))).toEqual([]);
    expect(await show(approvals({ approved: true, approvedBy: [ann] }))).toEqual(['Approved · ann']);
    expect(await show(approvals({ approved: true, required: 2, approvedBy: [ann, bob] }))).toEqual(['Approved · ann, bob']);
    expect(await show(approvals({ required: 2, left: 2 }))).toEqual(['2 approvals needed']);
    expect(await show(approvals({ required: 2, left: 1, approvedBy: [ann] }))).toEqual(['1 approval needed · ann']);
    expect(await show(null)).toEqual([]);
  });

  it('says which other open ones change the same files, and opens one', async () => {
    await show(null);
    const props = mockOverlap.mock.calls[0]?.[0];
    expect(props).toMatchObject({ forge: 'gitlab', number: 12 });
    props?.onOpen({ number: 3, title: 'Other' });
    expect(mockOpened).toHaveBeenCalledWith({ projectId: 'p', folder: '/work/widgets', remote: undefined }, 3, 'Other');
    mockOverlap.mockClear();
    await show(null, { state: 'merged' });
    expect(mockOverlap).not.toHaveBeenCalled();
  });

  it('tells the Overview once it is not open any more', async () => {
    const row = { kind: 'pull', repoPath: '/work/widgets', id: 12 };
    await show(null);
    expect(mockGone).toHaveBeenLastCalledWith('p', row, false);
    await show(null, { state: 'merged' });
    expect(mockGone).toHaveBeenLastCalledWith('p', row, true);
  });
});
