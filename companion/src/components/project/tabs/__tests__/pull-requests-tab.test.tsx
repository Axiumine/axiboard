// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list of the pull requests: the search, whose pull requests, and the prompt about those shown.
import { act } from 'react';
import { afterEach, beforeEach, expect, it, jest } from '@jest/globals';

import { pressLabel, pressText, textsOf } from '@/activity/testing/press';
import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import type { Project } from '@/projects/model';
import { pullRequest, repository } from '@/pulls/testing';
import { PullRequestsTab } from '../PullRequestsTab';

const mockCopied = jest.fn<(text: string) => void>();
const mockPushed = jest.fn<(to: unknown) => void>();

jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('expo-clipboard', () => ({ setStringAsync: async (text: string) => mockCopied(text) }));
jest.mock('expo-router', () => ({ router: { push: (to: unknown) => mockPushed(to) }, useFocusEffect: () => {} }));
jest.mock('@/store/connection', () => {
  const changes = new Set<() => void>();
  return { ...jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection, onComputerChange: (listener: () => void) => changes.add(listener), changes };
});
jest.mock('@/git/chosen-remotes', () => ({ useChosenRemotes: () => [undefined, () => {}], firstAge: () => ({}) }));
jest.mock('@/windows/open', () => ({ useCanOpenWindows: () => false }));
jest.mock('@/pulls/web', () => ({ openPullRequestWindow: () => {}, windowActionLabel: () => 'Open full screen' }));
jest.mock('@/components/PullRefresh', () => ({ usePullRefresh: () => undefined }));
jest.mock('@/components/pulls/PullRequestFiles', () => ({ PullRequestFiles: () => null }));
jest.mock('@/components/pulls/PullRequestWebPage', () => ({ openInAppBrowser: () => {} }));
jest.mock('../../useTabScroll', () => ({ useTabScroll: () => ({}) }));
jest.mock('@/components/Sheet', () => {
  const { createElement, Fragment } = jest.requireActual<typeof import('react')>('react');
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  const Sheet = ({ visible, title, options, children }: { visible: boolean; title?: string; options?: { label: string; onPress: () => void; disabled?: boolean }[]; children?: React.ReactNode }) =>
    visible ? createElement(Fragment, null, createElement(Text, null, `Sheet: ${title}`), children, ...(options ?? []).map((option) => createElement(Text, { key: option.label, onPress: option.disabled ? undefined : option.onPress }, option.label))) : null;
  return { Sheet };
});

const A = '/code/widgets';
const B = '/code/gadgets';
const project = { id: 'p', name: 'Widgets', root: '/code', folders: [{ path: A }, { path: B }] } as unknown as Project;
const repositories = [
  { path: A, git: true },
  { path: B, git: true },
] as never;
const text = (number: number, body: string, files: string[] = []) => ({ number, updatedAt: '2026-03-20T10:00:00Z', body, comments: [], files, truncated: false });
const TEXTS: Record<number, object> = { 1: text(1, 'Uses the session table.', ['db/login.sql']), 2: text(2, 'Nothing else.') };
const isShown = (renderer: Parameters<typeof textsOf>[0], title: string) => textsOf(renderer).includes(title);

beforeEach(() => {
  newDesktop();
  mockCopied.mockClear();
  for (const method of ['get-pull-requests', 'get-pull-request-conversation', 'get-pull-request-texts']) desktop.methods.add(method);
  desktop.answers['get-pull-requests'] = ([, folder]) => ({
    ok: true,
    remote: 'origin',
    repo: repository({ nameWithOwner: folder === A ? 'acme/widgets' : 'acme/gadgets' }),
    items: folder === A ? [pullRequest(1, { title: 'Add the login page' }), pullRequest(2, { title: 'Fix the footer', author: 'bob', viewerDidAuthor: true })] : [pullRequest(9, { title: 'Gadget nine' })],
  });
  desktop.answers['get-pull-request-texts'] = ([, , { numbers }]) => ({ ok: true, items: numbers.map((number: number) => TEXTS[number] ?? text(number, '')) });
  desktop.answers['get-pull-requests-page'] = ([, , { after }]) => ({ ok: true, items: [pullRequest(after ? 21 : 20, { title: after ? 'Merged older' : 'Merged one', state: 'MERGED' })], totalCount: 2, hasNextPage: !after, endCursor: after ? null : 'next' });
});
afterEach(async () => {
  await unmountAll();
  // Another computer: the texts read for this test are forgotten.
  for (const listener of jest.requireMock<{ changes: Set<() => void> }>('@/store/connection').changes) listener();
});

const open = (paths: string[] = [A]) => show(<PullRequestsTab project={project} repositories={repositories} shownPaths={paths} />);
type Shown = Awaited<ReturnType<typeof open>>;

async function type(renderer: Shown, words: string): Promise<void> {
  const field = renderer.container.queryAll((node) => node.props.accessibilityLabel === 'Search pull requests')[0];
  await act(async () => {
    (field?.props.onChangeText as (words: string) => void)(words);
  });
  // The list follows once the typing has stopped for a moment.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 220));
  });
  await settle();
}

it('finds the words in the titles, the descriptions and the files, and says where', async () => {
  const list = await open();
  expect([isShown(list, 'Add the login page'), isShown(list, 'Fix the footer')]).toEqual([true, true]);
  await type(list, 'session');
  expect(textsOf(list)).toEqual(expect.arrayContaining(['1 of 2 pull requests match', 'Found in description']));
  expect(isShown(list, 'Fix the footer')).toBe(false);
  await type(list, '*.sql');
  expect(textsOf(list)).toEqual(expect.arrayContaining(['Found in 1 file']));
  await type(list, 'nowhere');
  expect(textsOf(list)).toEqual(expect.arrayContaining(['0 of 2 pull requests match', 'No open or draft pull requests matching “nowhere”']));
  await pressLabel(list, 'Clear search');
  await settle();
  expect(isShown(list, 'Fix the footer')).toBe(true);
  expect(asked('get-pull-request-texts')).toHaveLength(1);
});

it('marks the words in a title', async () => {
  const list = await open();
  await type(list, 'login');
  expect(textsOf(list)).toEqual(expect.arrayContaining(['login']));
});

it('says what could not be searched, and tries again', async () => {
  const good = desktop.answers['get-pull-request-texts']!;
  desktop.answers['get-pull-request-texts'] = () => ({ error: 'GitHub is busy.' });
  const list = await open();
  await type(list, 'session');
  expect(textsOf(list)).toEqual(expect.arrayContaining(['2 pull requests could not be searched: GitHub is busy.']));
  desktop.answers['get-pull-request-texts'] = good;
  await pressText(list, 'Retry');
  await settle();
  expect(textsOf(list)).toEqual(expect.arrayContaining(['1 of 2 pull requests match']));
});

it('shows the pull requests of the people chosen, the account first', async () => {
  const list = await open([A, B]);
  await pressLabel(list, 'People: Everyone');
  const people = list.container.queryAll((node) => node.props.accessibilityRole === 'checkbox').map((node) => node.props.accessibilityLabel);
  expect(people).toEqual(['bob, you, 1', 'ann, 2']);
  await pressLabel(list, 'bob, you, 1');
  expect([isShown(list, 'Fix the footer'), isShown(list, 'Gadget nine')]).toEqual([true, false]);
  await pressText(list, 'Everyone');
  expect(isShown(list, 'Gadget nine')).toBe(true);
});

it('copies a prompt about what is shown, each repository by its name', async () => {
  const list = await open([A, B]);
  await pressText(list, 'Prompt');
  expect(textsOf(list)).toContain('Sheet: 3 pull requests shown');
  await pressText(list, 'Numbers and titles');
  const copied = String(mockCopied.mock.calls[0]?.[0]);
  expect(copied).toContain('- #1 Add the login page');
  expect(copied).toContain('gh pr view <number> --repo acme/gadgets --comments');
  expect(textsOf(list)).toContain('Copied a prompt with the numbers and titles of 3 pull requests.');
});

it('reads longer pages of the merged ones while it searches, and counts what it read', async () => {
  const list = await open();
  await type(list, 'merged');
  await pressLabel(list, 'Show: Open, Draft');
  await pressText(list, 'Merged');
  await settle();
  expect(asked('get-pull-requests-page')[0]?.[2]).toEqual({ states: ['MERGED'], first: 100 });
  expect(textsOf(list)).toEqual(expect.arrayContaining(['1 of 2 merged read', 'Load 100 more']));
  await pressText(list, 'Load 100 more');
  await settle();
  expect(asked('get-pull-requests-page')[1]?.[2]).toEqual({ states: ['MERGED'], first: 100, after: 'next' });
  expect(textsOf(list)).toEqual(expect.arrayContaining(['2 of 2 merged read', '2 of 4 pull requests match']));
});

it('has no search with an older computer', async () => {
  desktop.methods.delete('get-pull-request-texts');
  const list = await open();
  expect(list.container.queryAll((node) => node.props.accessibilityLabel === 'Search pull requests')).toEqual([]);
  expect(isShown(list, 'Everyone')).toBe(true);
});
