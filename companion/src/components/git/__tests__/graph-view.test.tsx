// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClientProvider } from '@tanstack/react-query';
import { IsFocusedContext } from 'expo-router/build/react-navigation/core/useIsFocused';
import { createRoot } from 'test-renderer';

import { useGitInfo } from '@/git/info-query';
import { ScreenShown } from '@/layout/shown';
import { computer } from '@/overview/testing/fake-connection';
import { queryClient } from '@/remote/query';
import { GitGraphView } from '../GitGraphView';

// The Git Graph as a view of the Git tab, which keeps it mounted behind the others.

const mockFront = new Set<(front: boolean) => void>();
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
  // The real one: it reads the focus context, which is all a window of its own gives (WindowNavigation).
  useIsFocused: jest.requireActual<typeof import('expo-router/build/react-navigation/core/useIsFocused')>('expo-router/build/react-navigation/core/useIsFocused').useIsFocused,
}));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/components/git/CommitDetails', () => ({ CommitDetails: () => null }));
jest.mock('@/components/git/UncommittedPanel', () => ({ UncommittedPanel: () => null }));
jest.mock('@/components/git/GitBar', () => ({ GitBar: () => null }));
jest.mock('@/components/git/GraphTools', () => ({ FindBar: () => null, GraphTools: () => null, PhoneGitBar: () => null }));
jest.mock('@/components/PullRefresh', () => ({ usePullRefresh: () => undefined }));
jest.mock('@/components/Sheet', () => ({ Sheet: () => null }));
jest.mock('@/components/TextPrompt', () => ({ TextPrompt: () => null }));

/** The changes of an open repository, which read the same repository. */
function Changes() {
  useGitInfo('p');
  return null;
}

let root: ReturnType<typeof createRoot>;
const draw = async (active: boolean, focused = true, onScreen: boolean | null = null) => {
  await act(async () => {
    root.render(
      <QueryClientProvider client={queryClient}>
        <IsFocusedContext.Provider value={focused}>
          <ScreenShown.Provider value={onScreen}>
            <Changes />
            <GitGraphView projectId="p" folders={['/work/shop']} embedded active={active} />
          </ScreenShown.Provider>
        </IsFocusedContext.Provider>
      </QueryClientProvider>,
    );
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
};
const reads = () => ['get-project-git-graph', 'get-project-git-info'].map((method) => computer.callsOf(method).length);
/** The app leaves the front and comes back. */
const comeBack = async () => {
  await act(async () => {
    for (const front of [false, true]) for (const listener of [...mockFront]) listener(front);
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
};

beforeEach(() => {
  computer.reset();
  computer.answers({
    'get-project-git-graph': () => ({ hasMore: false, commits: [], stashes: [], uncommitted: null, refs: null }),
    'get-project-git-info': () => ({ repositories: [] }),
    'get-git-graph-remotes': () => ({ remotes: [] }),
    'get-git-graph-global-preferences': () => ({}),
  });
  queryClient.setDefaultOptions({ queries: { staleTime: Infinity, retry: false, gcTime: Infinity } });
  root = createRoot();
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  queryClient.clear();
});

describe('the Git Graph of the Git tab', () => {
  it('reads again when it comes back into view, once, and not while it stays', async () => {
    await draw(true);
    expect(reads()).toEqual([1, 1]);
    await draw(false);
    expect(reads()).toEqual([1, 1]);
    await draw(true);
    expect(reads()).toEqual([2, 2]);
    await draw(true);
    expect(reads()).toEqual([2, 2]);
  });

  it('reads again when its screen is back in front', async () => {
    await draw(true);
    await draw(true, false);
    expect(reads()).toEqual([1, 1]);
    await draw(true);
    expect(reads()).toEqual([2, 2]);
  });

  it('reads again when the app comes back to the front, once, and not while out of view', async () => {
    await draw(true);
    await comeBack();
    expect(reads()).toEqual([2, 2]);
    await draw(false);
    await comeBack();
    expect(reads()).toEqual([2, 2]);
  });

  it("reads again on a Duo's left screen, in sight without the focus", async () => {
    await draw(true, false, true);
    await comeBack();
    expect(reads()).toEqual([2, 2]);
  });

  it('passes a tap on to what is over it, so a dialog opened from a row takes the first one', async () => {
    await draw(true);
    const sideways = root.container.queryAll((node) => node.props.horizontal === true);
    expect(sideways.map((node) => node.props.keyboardShouldPersistTaps)).toEqual(['handled']);
  });
});
