// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The lists of the issues of GitHub and of GitLab, with their search and their filters: what the computer is asked.
import { act } from 'react';
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';

import { pressText, textsOf } from '@/activity/testing/press';
import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { IssuesList } from '@/components/gitlab/IssuesList';
import { GithubIssues } from '../GithubIssues';

jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('expo-router', () => ({ router: {} }));
jest.mock('@/store/connection', () => ({ ...jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection, onDesktopEvent: () => () => {} }));
jest.mock('@/git/chosen-remotes', () => ({ useChosenRemotes: () => [undefined, () => {}], firstAge: () => ({}) }));
jest.mock('@/factory/mark-queries', () => ({ useFactoryMarks: () => null }));
jest.mock('@/factory/queries', () => ({ useFactorySend: () => ({ send: async () => {} }) }));
jest.mock('@/components/PullRefresh', () => ({ usePullRefresh: () => undefined }));
jest.mock('@/components/pulls/PullRequestWebPage', () => ({ openInAppBrowser: () => {} }));
jest.mock('@/components/Sheet', () => jest.requireActual('@/components/testing/sheet'));

type Shown = Awaited<ReturnType<typeof show>>;
async function tap(list: Shown, ...labels: string[]): Promise<void> {
  for (const label of labels) {
    expect(await pressText(list, label)).toBe(true);
    await settle();
  }
}
async function search(list: Shown, text: string): Promise<void> {
  const field = () => list.container.queryAll((node) => node.type === 'TextInput' && node.props.accessibilityLabel === 'Search issues')[0]!;
  await act(async () => {
    (field().props.onChangeText as (text: string) => void)(text);
  });
  await act(async () => {
    (field().props.onSubmitEditing as () => void)();
  });
  await settle();
}
const EMPTY = 'No issues match your search. Change the search or the filters, or clear them.';

beforeEach(() => {
  newDesktop();
  desktop.answers['get-issues'] = () => ({ ok: true, remote: 'origin', remotes: [], items: [], openCount: 3, closedCount: 1, hasNextPage: false });
  desktop.answers['get-gitlab-issues'] = () => ({ ok: true, items: [], openCount: 3, closedCount: 1, nextPage: null });
  desktop.answers['get-gitlab-issue-candidates'] = () => ({ ok: true, items: [{ id: '1', login: 'ann' }] });
});
afterEach(unmountAll);

it("asks GitHub's search for what is written, and for what the chips and the filters change in it", async () => {
  const last = () => (asked('get-issues').at(-1)?.[2] as { query: string }).query;
  const list = await show(<GithubIssues projectId="p" folder="/code/widgets" active />);
  expect(last()).toBe('is:open');
  expect(textsOf(list)).toEqual(expect.arrayContaining(['No open issues', '3 open, 1 closed']));
  expect(textsOf(list)).not.toContain('Clear filter');
  await search(list, 'is:open login');
  expect(last()).toBe('is:open login');
  expect(textsOf(list)).toContain(EMPTY);
  await tap(list, 'Closed');
  expect(last()).toBe('is:closed login');
  await tap(list, 'Sort', 'Oldest');
  expect(last()).toBe('is:closed login sort:created-asc');
  // What GitHub would not be asked is not searched.
  await search(list, 'x'.repeat(301));
  expect(last()).toBe('is:closed login sort:created-asc');
  await tap(list, 'Clear filter');
  expect(textsOf(list)).toContain('No open issues');
});

it('asks GitLab for the issues its filter leaves', async () => {
  const last = () => (asked('get-gitlab-issues').at(-1)?.[2] as { filter: object }).filter;
  const list = await show(<IssuesList gitlabRef={{ projectId: 'p', folder: '/code/widgets', remote: undefined }} active />);
  expect(last()).toMatchObject({ state: 'opened', search: '', confidential: 'any' });
  await tap(list, 'All');
  expect(textsOf(list)).toEqual(expect.arrayContaining(['No issues']));
  await tap(list, 'Author', 'ann');
  await tap(list, 'Confidential', 'Confidential issues');
  await search(list, 'login');
  expect(last()).toMatchObject({ state: 'all', search: 'login', author: 'ann', confidential: 'only' });
  expect(textsOf(list)).toContain(EMPTY);
  await search(list, 'x'.repeat(201));
  expect(last()).toMatchObject({ search: 'login' });
  await tap(list, 'Clear filter');
  expect(textsOf(list)).toContain('No issues');
  expect(textsOf(list)).not.toContain('Clear filter');
});
