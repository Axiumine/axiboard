// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { pressText, textsOf } from '@/activity/testing/press';
import FileDiffScreen from '@/app/file-diff';
import TimelineScreen from '@/app/timeline';
import { timelineFolder } from '@/files/model';
import { queryClient } from '@/remote/query';

const mockPush = jest.fn();
const mockCopy = jest.fn(async (_text: string) => true);
let mockParams: Record<string, string> = {};
let mockRepo: string | null = '/work/shop';
jest.mock('expo-clipboard', () => ({ setStringAsync: (text: string) => mockCopy(text) }));
jest.mock('expo-router', () => ({
  router: { push: (to: unknown) => mockPush(to) },
  Stack: { Screen: ({ options }: { options: { headerRight?: () => React.ReactNode } }) => options.headerRight?.() ?? null },
  useLocalSearchParams: () => mockParams,
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/components/HeaderButton', () => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return { HeaderButton: ({ accessibilityLabel, onPress }: { accessibilityLabel: string; onPress: () => void }) => <Text onPress={onPress}>{accessibilityLabel}</Text> };
});
jest.mock('@/components/PullRefresh', () => ({ usePullRefresh: () => undefined }));
jest.mock('@/components/git/useReadOnReturn', () => ({ useOnFront: () => {} }));
jest.mock('@/components/git/DiffBody', () => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return { DiffBody: () => <Text>the changes</Text> };
});
jest.mock('@/components/files/CodeEditor', () => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return { CodeEditor: ({ text, editable }: { text: string; editable: boolean }) => <Text>{`${editable ? 'edits' : 'reads'} ${text}`}</Text> };
});
jest.mock('@/components/Sheet', () => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    Sheet: ({ options }: { options: { label: string; onPress: () => void; disabled?: boolean }[] }) =>
      options.map(({ label, onPress, disabled }) => (
        <Text key={label} onPress={disabled ? undefined : onPress}>
          {label}
        </Text>
      )),
  };
});
const mockEntry = { hash: 'a'.repeat(40), shortHash: 'aaaaaaa', subject: 'Fix the cart', authorName: 'Ann', date: 1, path: 'cart.ts', oldPath: null };
jest.mock('@/projects/queries', () => ({ useProject: (id?: string) => ({ project: id ? { id, root: '/work/plans', folders: [{ path: '/work/shop' }] } : undefined }) }));
jest.mock('@/store/connection', () => ({
  useConnection: () => true,
  request: async (method: string) => (method === 'get-file-timeline' ? { ok: true, repoRoot: mockRepo, entries: [mockEntry] } : { ok: true, oldContent: 'old', newContent: 'new' }),
}));

const mounted: ReturnType<typeof createRoot>[] = [];
async function open(Screen: () => React.ReactNode, params: Record<string, string>) {
  mockParams = params;
  const screen = createRoot();
  mounted.push(screen);
  await act(async () => {
    screen.render(
      <QueryClientProvider client={queryClient}>
        <Screen />
      </QueryClientProvider>,
    );
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  return screen;
}
/** A long press on the row of the commit. */
async function openMenu(screen: Awaited<ReturnType<typeof open>>) {
  type Fiber = { memoizedProps?: { onLongPress?: () => void }; return: Fiber | null };
  let at = screen.container.queryAll((node) => node.type === 'Text' && node.children.join('') === mockEntry.subject)[0]!.unstable_fiber as Fiber | null;
  while (at && !at.memoizedProps?.onLongPress) at = at.return;
  await act(async () => at!.memoizedProps!.onLongPress!());
}

afterEach(async () => {
  for (const screen of mounted.splice(0)) {
    await act(async () => {
      screen.unmount();
    });
  }
  queryClient.clear();
});
beforeEach(() => {
  mockPush.mockClear();
  mockRepo = '/work/shop';
});

describe('the menu of a commit in the Timeline', () => {
  it('opens its changes, the file at that version and the graph, and copies its id', async () => {
    const screen = await open(TimelineScreen, { root: '/work/shop', path: 'cart.ts', projectId: 'p' });
    await openMenu(screen);
    await pressText(screen, 'Open file at this version');
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/file-diff', params: expect.objectContaining({ hash: mockEntry.hash, view: 'file' }) });
    await pressText(screen, 'Open changes');
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/file-diff', params: expect.objectContaining({ hash: mockEntry.hash, view: 'changes' }) });
    await pressText(screen, 'Show in Git Graph');
    expect(mockPush).toHaveBeenLastCalledWith({ pathname: '/graph', params: { projectId: 'p', folder: '/work/shop', commit: mockEntry.hash } });
    await pressText(screen, 'Copy commit ID');
    expect(mockCopy).toHaveBeenLastCalledWith(mockEntry.hash);
    await pressText(screen, 'Copy commit message');
    expect(mockCopy).toHaveBeenLastCalledWith(mockEntry.subject);
  });

  it('has no graph for a repository that is not a folder of the project, and no file for a folder', async () => {
    mockRepo = '/work';
    const screen = await open(TimelineScreen, { root: '/work/shop', path: 'src', dir: '1', projectId: 'p' });
    await openMenu(screen);
    expect(textsOf(screen)).not.toContain('Open changes');
    expect(await pressText(screen, 'Show in Git Graph')).toBe(false);
  });

  it('knows the repository by its path or by the one it is a link to', () => {
    const project = { root: '/work/plans/', folders: [{ path: '/link', realPath: '/real' }] } as never;
    expect(timelineFolder(project, '/work/plans')).toBe('/work/plans/');
    expect(timelineFolder(project, '/real/')).toBe('/link');
    expect(timelineFolder(project, null)).toBeUndefined();
  });
});

describe('a file at a commit', () => {
  it('is read as the commit left it, and back to what it changed', async () => {
    const screen = await open(FileDiffScreen, { root: '/work/shop', path: 'cart.ts', hash: mockEntry.hash, view: 'file' });
    expect(textsOf(screen)).toContain('reads new');
    await pressText(screen, 'Show the changes');
    expect(textsOf(screen)).toContain('the changes');
    await pressText(screen, 'Show the file at this version');
    expect(textsOf(screen)).toContain('reads new');
  });
});
