// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, type ReactNode } from 'react';
import { beforeEach, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { WindowRoot } from '../WindowRoot';
import type { WindowTab } from '../window-spec';

// The window of a project changes tab in place: an Overview that is composed in it is left as on the project's page.

let mockHeld: { projectId: string; go: () => void }[] = [];
/** The page of the project, and the strip of its tabs over it. */
let mockShown: { tab: WindowTab; onTab: (tab: WindowTab) => void };
let mockStrip: (tab: WindowTab) => void;

jest.mock('@/overview/edit/leave', () => ({
  afterOverview: (projectId: string, go: () => void) => {
    mockHeld.push({ projectId, go });
  },
}));
jest.mock('../ProjectWindow', () => ({
  ProjectWindow: ({ tab, onTab }: typeof mockShown) => {
    mockShown = { tab, onTab };
    return null;
  },
}));
jest.mock('../WindowTabs', () => ({
  WindowTabs: ({ onChange }: { onChange: typeof mockStrip }) => {
    mockStrip = onChange;
    return null;
  },
}));
jest.mock('../WindowFrame', () => ({ WindowFrame: ({ children }: { children: ReactNode }) => children }));
jest.mock('../WindowNavigation', () => ({
  WindowNavigation: ({ tabs, children }: { tabs: ReactNode; children: ReactNode }) => (
    <>
      {tabs}
      {children}
    </>
  ),
}));
jest.mock('@/remote/random', () => ({}));
jest.mock('@/projects/queries', () => ({ useProject: () => ({ project: { name: 'Shop' } }) }));
jest.mock('@/sessions/titles', () => ({ useSessionTitle: () => '' }));
jest.mock('react-native-gesture-handler', () => ({ GestureHandlerRootView: ({ children }: { children: ReactNode }) => children }));
jest.mock('react-native-keyboard-controller', () => ({ KeyboardProvider: ({ children }: { children: ReactNode }) => children }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaProvider: ({ children }: { children: ReactNode }) => children }));
jest.mock('@/app/(tabs)/notifications', () => ({}));
jest.mock('@/app/(tabs)/processes', () => ({}));
jest.mock('@/app/(tabs)/stats', () => ({}));
jest.mock('@/app/compare-files', () => ({ __esModule: true, default: () => null }));
jest.mock('@/app/diff', () => ({ __esModule: true, default: () => null }));
jest.mock('@/app/file', () => ({ __esModule: true, default: () => null }));
jest.mock('@/app/file-diff', () => ({ __esModule: true, default: () => null }));
jest.mock('@/components/composer/CommandsWindow', () => ({}));
jest.mock('@/components/git/GitChanges', () => ({}));
jest.mock('@/components/notes/NoteEditor', () => ({}));
jest.mock('@/components/notifications/NotificationDialogs', () => ({}));
jest.mock('@/components/pulls/PullRequestWebPage', () => ({}));
jest.mock('../SessionWindow', () => ({}));

const go = (tab: WindowTab, by: 'page' | 'strip') => act(() => (by === 'page' ? mockShown.onTab(tab) : mockStrip(tab)));

beforeEach(async () => {
  mockHeld = [];
  await act(async () => {
    createRoot().render(<WindowRoot window={JSON.stringify({ kind: 'project', projectId: 'p', tab: 'overview' })} />);
  });
});

it.each(['page', 'strip'] as const)('goes to another tab from its %s once the Overview is left, and comes back to it at once', (by) => {
  go('plan', by);
  expect(mockHeld.map(({ projectId }) => projectId)).toEqual(['p']);
  expect(mockShown.tab).toBe('overview');
  act(() => mockHeld[0]?.go());
  expect(mockShown.tab).toBe('plan');
  go('overview', by);
  expect(mockShown.tab).toBe('overview');
  expect(mockHeld).toHaveLength(1);
});
