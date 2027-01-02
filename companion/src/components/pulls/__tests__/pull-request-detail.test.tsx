// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page of a pull request: what opens from it in the app.
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';

import { pressText, textsOf } from '@/activity/testing/press';
import { desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import type { Check, PullRequestHead } from '@/pulls/model';
import { pullRequest, repository } from '@/pulls/testing';
import { PullRequestDetail } from '../PullRequestDetail';

const mockPushed = jest.fn<(to: unknown) => void>();

jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('expo-clipboard', () => ({}));
jest.mock('expo-router', () => ({ router: { push: (to: unknown) => mockPushed(to) } }));
jest.mock('@/store/connection', () => ({ ...jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection, onDesktopEvent: () => () => {} }));
jest.mock('@/git/chosen-remotes', () => ({ firstAge: () => ({}) }));
jest.mock('@/overview/gone-rows', () => ({ useGoneRow: () => {} }));
jest.mock('@/layout/size', () => ({ useAreaWidth: () => 400 }));
jest.mock('@/components/PullRefresh', () => ({ usePullRefresh: () => undefined }));
jest.mock('@/components/Sheet', () => ({ Sheet: () => null }));
jest.mock('@/components/TextPrompt', () => ({ TextPrompt: () => null }));
jest.mock('@/components/chat/ChatMarkdown', () => ({ ChatMarkdown: () => null }));
jest.mock('@/components/git/DiffLines', () => ({ DiffLines: () => null }));
jest.mock('@/components/agents/away/SaveAsTrialButton', () => ({ SaveAsTrialButton: () => null }));
jest.mock('@/components/project/useStartOnItem', () => ({ useStartOnItem: () => ({ start: null, sheet: null }) }));
jest.mock('../PullConflicts', () => ({ PullConflicts: () => null }));
jest.mock('../PullRequestFiles', () => ({ PullRequestFiles: () => null, CommitFiles: () => null }));
jest.mock('../PullRequestWebPage', () => ({ openInAppBrowser: () => {} }));

const REF = { projectId: 'p', folder: '/code/widgets', remote: 'origin', number: 7 };
const WHERE = { projectId: 'p', folder: '/code/widgets', remote: 'origin' };
const head = { ...pullRequest(7), body: '', bodyHtml: '', avatar: null, association: '', editedAt: null, mine: false, can: {}, mergeStateStatus: 'CLEAN', reactions: [], reviewers: [], assignees: [], labels: [], pendingReviewId: null } as unknown as PullRequestHead;
const check = (more: Partial<Check>): Check => ({ kind: 'run', id: 5, name: 'build', title: '', group: 'CI', app: 'GitHub Actions', runId: 90, event: 'push', status: 'COMPLETED', conclusion: 'SUCCESS', bucket: 'pass', startedAt: null, completedAt: null, url: '', required: false, actions: true, ...more });
let checks: Check[];

beforeEach(() => {
  newDesktop();
  mockPushed.mockClear();
  checks = [check({})];
  desktop.methods = new Set(['get-overlapping-pulls', 'get-actions-run']);
  desktop.answers = {
    'get-pull-request-conversation': () => ({ ok: true, pr: head, threads: [], timeline: { items: [], totalCount: 0, hasNextPage: false, endCursor: null } }),
    'get-pull-requests': () => ({ ok: true, repo: repository(), items: [pullRequest(7)] }),
    'get-pull-request-checks': () => ({ ok: true, checks }),
    'get-overlapping-pulls': () => ({ ok: true, items: [{ number: 3, title: 'Other', url: '', files: ['a.ts'] }], incomplete: false }),
  };
});
afterEach(unmountAll);

async function checksTab() {
  const page = await show(<PullRequestDetail pullRef={REF} />);
  await pressText(page, 'Checks');
  await settle();
  return page;
}

it('opens the page of another that changes the same files', async () => {
  const page = await show(<PullRequestDetail pullRef={REF} />);
  await pressText(page, '1 open pull request changes the same files');
  await pressText(page, '#3 Other');
  expect(mockPushed).toHaveBeenCalledWith({ pathname: '/pulls/[number]', params: { ...WHERE, number: '3', title: 'Other' } });
});

it('opens a check in the Actions view: its job, or its run when it has none', async () => {
  const page = await checksTab();
  await pressText(page, 'Open in Actions');
  expect(mockPushed).toHaveBeenCalledWith({ pathname: '/actions/job/[id]', params: { ...WHERE, id: '5', runId: '90', title: 'build' } });
  await unmountAll();
  checks = [check({ id: null })];
  await pressText(await checksTab(), 'Open in Actions');
  expect(mockPushed).toHaveBeenLastCalledWith({ pathname: '/actions/run/[id]', params: { ...WHERE, id: '90', title: 'CI' } });
});

it('has no way to Actions for a check of another app, or with an older computer', async () => {
  checks = [check({ actions: false })];
  expect(textsOf(await checksTab())).not.toContain('Open in Actions');
  await unmountAll();
  checks = [check({})];
  desktop.methods.delete('get-actions-run');
  expect(textsOf(await checksTab())).not.toContain('Open in Actions');
});
