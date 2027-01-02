// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, type ReactElement, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'test-renderer';

import CompareScreen from '@/app/compare';
import DiffScreen from '@/app/diff';
import FileDiffScreen from '@/app/file-diff';
import FilesScreen from '@/app/files';
import TimelineScreen from '@/app/timeline';
import { WorktreesTab } from '@/components/project/tabs/WorktreesTab';
import { UNCOMMITTED_HASH } from '@/git/compare';
import { computer } from '@/overview/testing/fake-connection';
import { queryClient } from '@/remote/query';
import { GitChanges } from '../GitChanges';
import { StepDiffPager } from '../StepDiffPager';

// The pages of Git and Files: what may have changed is read again when the app comes back to the front, and the last
// row scrolls clear of the navigation bar.

const mockFront = new Set<(front: boolean) => void>();
let mockParams: Record<string, string> = {};

jest.mock('@/notifications/front', () => ({
  onFront: (listener: (front: boolean) => void) => {
    mockFront.add(listener);
    return () => {
      mockFront.delete(listener);
    };
  },
}));
jest.mock('@/store/connection', () => jest.requireActual('@/overview/testing/fake-connection'));
jest.mock('expo-router', () => ({
  router: { push: () => {} },
  Stack: { Screen: () => null },
  useFocusEffect: () => {},
  useLocalSearchParams: () => mockParams,
  useNavigation: () => ({}),
}));
jest.mock('expo-router/react-navigation', () => ({ CommonActions: {}, useRoute: () => ({ key: 'compare' }), useNavigationState: (select: (state: { routes: [] }) => unknown) => select({ routes: [] }) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 48, left: 0, right: 0 }) }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('expo-clipboard', () => ({}));
jest.mock('@/layout/size', () => ({ useAreaWidth: () => 400 }));
jest.mock('@/components/git/DiffBody', () => ({ DiffBody: () => null }));
jest.mock('@/components/git/RepositoryBlock', () => ({ RepositoryBlock: () => null }));
jest.mock('@/components/git/CommitDetails', () => ({ DiffStat: () => null }));
jest.mock('@/components/git/FileViewToggle', () => ({ FileViewToggle: () => null }));
jest.mock('@/components/files/CodeEditor', () => ({ CodeEditor: () => null }));
jest.mock('@/components/files/CursorBar', () => ({ CursorBar: () => null }));
jest.mock('@/components/files/FindBar', () => ({ FindBar: () => null }));
jest.mock('@/components/HeaderButton', () => ({ HeaderButton: () => null }));
jest.mock('@/components/PullRefresh', () => ({ usePullRefresh: () => undefined }));
jest.mock('@/components/Sheet', () => ({ Sheet: () => null }));
jest.mock('@/components/TextPrompt', () => ({ TextPrompt: () => null }));
jest.mock('@/components/worktrees/SelectionBar', () => ({ SelectionBar: () => null }));
jest.mock('@/components/project/useTabScroll', () => ({ useTabScroll: () => ({}) }));
jest.mock('@/projects/open-session', () => ({ useOpenSession: () => () => {} }));
jest.mock('@/projects/ui-store', () => ({ useProjectUi: (_id: string, select: (ui: object) => unknown) => [select({})] }));

const STEP = { from: 'a1', to: UNCOMMITTED_HASH };
const CHANGE = { path: 'a.txt', status: 'M' };

let root: ReturnType<typeof createRoot>;
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

async function draw(element: ReactNode) {
  await act(async () => {
    root.render(<QueryClientProvider client={queryClient}>{element}</QueryClientProvider>);
  });
  await settle();
}

async function comeBack() {
  await act(async () => {
    for (const listener of [...mockFront]) listener(false);
    for (const listener of [...mockFront]) listener(true);
  });
  await settle();
}

/** The scrolls of the page that leave the navigation bar's room under their last row. */
const clear = () => root.container.queryAll((node) => (node.props.contentContainerStyle as { paddingBottom?: number } | undefined)?.paddingBottom === 48);

beforeEach(() => {
  computer.reset();
  computer.offers('get-project-worktrees');
  computer.answers({
    'get-project-git-info': () => ({ repositories: [] }),
    'get-project-git-diff': () => ({ diff: '' }),
    'get-git-graph-file-diff-between': () => ({ oldContent: '', newContent: 'x' }),
    'get-git-graph-compare-detail': () => ({ ok: true, files: [] }),
    'get-git-graph-global-preferences': () => ({}),
    'get-file-timeline-diff': () => ({ ok: true, oldContent: '', newContent: 'x' }),
    'get-file-timeline': () => ({ ok: true, repoRoot: '/work/shop', entries: [] }),
    'list-project-directory': () => ({ entries: [] }),
    'get-project-worktrees': () => ({ repositories: [] }),
    'get-projects': () => [],
    'get-harnesses': () => [],
  });
  queryClient.setDefaultOptions({ queries: { staleTime: Infinity, retry: false, gcTime: Infinity } });
  mockParams = { projectId: 'p', folder: '/work/shop', path: 'a.txt', root: '/work/shop', hashes: 'a1,b2', labels: 'a1,b2' };
  root = createRoot();
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  queryClient.clear();
});

describe('back to the front', () => {
  const pages: [string, () => ReactElement, string][] = [
    ['the full-screen changes', () => <GitChanges projectId="p" />, 'get-project-git-info'],
    ['an open diff', () => <DiffScreen />, 'get-project-git-diff'],
    ["a file's uncommitted change", () => <FileDiffScreen />, 'get-file-timeline-diff'],
    ['the worktrees', () => <WorktreesTab project={{ id: 'p', folders: [] } as never} />, 'get-project-worktrees'],
  ];

  it.each(pages)('reads %s again, once', async (_name, page, method) => {
    await draw(page());
    expect(computer.callsOf(method)).toHaveLength(1);
    await comeBack();
    expect(computer.callsOf(method)).toHaveLength(2);
  });

  /** The comparison's pages are drawn once their width is known. */
  async function openStep() {
    await draw(<StepDiffPager projectId="p" folder="/work/shop" path="a.txt" steps={[STEP]} labels={['a1', 'now']} cells={[CHANGE as never]} step={0} onStep={() => {}} />);
    const pagesView = root.container.queryAll((node) => typeof node.props.onLayout === 'function')[0]!;
    await act(async () => {
      (pagesView.props.onLayout as (event: object) => void)({ nativeEvent: { layout: { width: 400 } } });
    });
    await settle();
  }

  it('reads a diff with the working tree again', async () => {
    await openStep();
    expect(computer.callsOf('get-git-graph-file-diff-between')).toHaveLength(1);
    expect(clear()).not.toHaveLength(0);
    await comeBack();
    expect(computer.callsOf('get-git-graph-file-diff-between')).toHaveLength(2);
  });

  it('keeps that diff, and its place, when reading it again fails', async () => {
    await openStep();
    computer.answers({
      'get-git-graph-file-diff-between': () => {
        throw new Error('The connection was lost');
      },
    });
    await comeBack();
    expect(computer.callsOf('get-git-graph-file-diff-between')).toHaveLength(2);
    expect(clear()).not.toHaveLength(0);
  });
});

describe('the last row', () => {
  const pages: [string, () => ReactElement][] = [
    ['the full-screen changes', () => <GitChanges projectId="p" />],
    ['a diff', () => <DiffScreen />],
    ["a file's change", () => <FileDiffScreen />],
    ['a folder', () => <FilesScreen />],
    ['a history', () => <TimelineScreen />],
    ['a comparison', () => <CompareScreen />],
  ];

  it.each(pages)('of %s scrolls clear of the navigation bar', async (_name, page) => {
    await draw(page());
    expect(clear()).not.toHaveLength(0);
  });
});
