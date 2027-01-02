// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, type ReactNode } from 'react';
import { beforeEach, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { WindowRoot } from '../WindowRoot';
import type { ProjectNav } from '@/components/project/useProjectTab';
import type { WindowTab } from '../window-spec';

// The window of a project changes tab in place: an Overview that is composed in it is left as on the project's page.

let mockHeld: { projectId: string; go: () => void }[] = [];
/** The page of the project, and the strip of its tabs over it. */
let mockShown: { nav: ProjectNav; file?: unknown };
let mockStrip: (tab: WindowTab) => void;

jest.mock('@/overview/edit/leave', () => ({
  afterOverview: (projectId: string, go: () => void) => {
    mockHeld.push({ projectId, go });
  },
}));
jest.mock('../ProjectWindow', () => ({
  ProjectWindow: (props: typeof mockShown) => {
    mockShown = props;
    return null;
  },
}));
jest.mock('../WindowTabs', () => ({
  WindowTabs: ({ onChange }: { onChange: typeof mockStrip }) => {
    mockStrip = onChange;
    return null;
  },
}));
let mockTitle = '';
jest.mock('../WindowFrame', () => ({
  WindowFrame: ({ title, children }: { title: string; children: ReactNode }) => {
    mockTitle = title;
    return children;
  },
}));
let mockHead: { bare?: boolean | undefined; params?: unknown };
jest.mock('../WindowNavigation', () => ({
  WindowNavigation: ({ tabs, bare, params, children }: { tabs: ReactNode; bare?: boolean; params?: unknown; children: ReactNode }) => {
    mockHead = { bare, params };
    return (
      <>
        {tabs}
        {children}
      </>
    );
  },
}));
jest.mock('@/remote/random', () => ({}));
let mockSessions: { sessionId: string }[] = [];
jest.mock('@/projects/queries', () => ({ useProject: () => ({ project: { name: 'Shop', sessions: mockSessions } }) }));
jest.mock('@/projects/model', () => ({ projectSessions: ({ sessions }: { sessions: unknown[] }) => sessions }));
jest.mock('@/sessions/titles', () => ({ useSessionTitle: () => '' }));
jest.mock('react-native-gesture-handler', () => ({ GestureHandlerRootView: ({ children }: { children: ReactNode }) => children }));
jest.mock('react-native-keyboard-controller', () => ({ KeyboardProvider: ({ children }: { children: ReactNode }) => children }));
jest.mock('react-native-safe-area-context', () => ({ SafeAreaProvider: ({ children }: { children: ReactNode }) => children }));
jest.mock('@/app/(tabs)/notifications', () => ({}));
jest.mock('@/app/(tabs)/processes', () => ({}));
jest.mock('@/app/(tabs)/stats', () => ({}));
function mockScreen(name: string) {
  return { __esModule: true, default: () => mockDrew(name) };
}
const mockDrew = (name: string): null => {
  mockScreens.push(name);
  return null;
};
let mockScreens: string[] = [];
jest.mock('@/app/compare', () => mockScreen('compare'));
jest.mock('@/app/compare-diff', () => mockScreen('compare-diff'));
jest.mock('@/app/file-at-revision', () => mockScreen('file-at-revision'));
jest.mock('@/app/untitled', () => mockScreen('untitled'));
jest.mock('@/components/session-map/SessionMapScreen', () => ({ SessionMapScreen: () => mockDrew('map') }));
jest.mock('@/components/voice/VoiceScreen', () => ({ VoiceScreen: () => mockDrew('voice') }));
jest.mock('@/components/composer/ImproveWindow', () => ({ ImproveWindow: ({ draftId }: { draftId: string }) => mockDrew(`improver of ${draftId}`) }));
jest.mock('@/app/compare-files', () => mockScreen('compare-files'));
jest.mock('@/app/diff', () => mockScreen('diff'));
jest.mock('@/app/file', () => mockScreen('file'));
jest.mock('@/app/file-diff', () => mockScreen('file-diff'));
jest.mock('@/components/composer/CommandsWindow', () => ({}));
jest.mock('@/components/git/GitChanges', () => ({}));
jest.mock('@/components/notes/NoteEditor', () => ({}));
jest.mock('@/components/notifications/NotificationDialogs', () => ({}));
jest.mock('@/components/pulls/PullRequestWebPage', () => ({}));
jest.mock('../SessionWindow', () => ({}));
jest.mock('../SidebarWindow', () => ({}));

const open = (spec: object) =>
  act(async () => {
    createRoot().render(<WindowRoot window={JSON.stringify(spec)} />);
  });
const go = (tab: WindowTab, by: 'page' | 'strip') => act(() => (by === 'page' ? mockShown.nav.selectTab(tab) : mockStrip(tab)));

beforeEach(async () => {
  mockHeld = [];
  mockScreens = [];
  mockSessions = [];
  await open({ kind: 'project', projectId: 'p', tab: 'overview' });
});

it.each(['page', 'strip'] as const)('goes to another tab from its %s once the Overview is left, and comes back to it at once', (by) => {
  go('plan', by);
  expect(mockHeld.map(({ projectId }) => projectId)).toEqual(['p']);
  expect(mockShown.nav.tab).toBe('overview');
  act(() => mockHeld[0]?.go());
  expect(mockShown.nav.tab).toBe('plan');
  go('overview', by);
  expect(mockShown.nav.tab).toBe('overview');
  expect(mockHeld).toHaveLength(1);
});

it('starts on the session or the file it was opened on, and its title says the tab', async () => {
  await open({ kind: 'project', projectId: 'p', tab: 'session', session: 's1' });
  expect([mockShown.nav.tab, mockShown.nav.sessionId, mockShown.nav.mode, mockTitle]).toEqual(['session', 's1', 'session', 'Shop · Sessions']);
  const file = { root: '/shop', path: 'a.ts' };
  await open({ kind: 'project', projectId: 'p', tab: 'files', file });
  expect([mockShown.nav.tab, mockShown.file, mockTitle]).toEqual(['files', file, 'Shop · Files']);
});

it('has the cards of the sessions, when the project has any', async () => {
  await open({ kind: 'project', projectId: 'p', tab: 'session' });
  expect(mockShown.nav.tab).toBe('overview');
  mockSessions = [{ sessionId: 's1' }];
  await open({ kind: 'project', projectId: 'p', tab: 'session' });
  expect([mockShown.nav.tab, mockShown.nav.mode]).toEqual(['session', 'cards']);
});

it.each([
  [{ kind: 'session-map' }, 'map', { bare: true }],
  [{ kind: 'voice' }, 'voice', { bare: false }],
  [{ kind: 'compare', params: { hashes: 'a,b' } }, 'compare', { bare: false, params: { hashes: 'a,b' } }],
  [{ kind: 'file-at-revision', params: { path: 'a.ts' } }, 'file-at-revision', { bare: false, params: { path: 'a.ts' } }],
  [{ kind: 'untitled', params: { id: 'x' } }, 'untitled', { bare: false, params: { id: 'x' } }],
  [{ kind: 'prompt-improver', sessionId: 's', draftId: 's:line', runtime: 'claude' }, 'improver of s:line', { bare: false }],
])('shows %j as its own screen does', async (spec, screen, head) => {
  await open(spec);
  expect(new Set(mockScreens)).toEqual(new Set([screen]));
  expect(mockHead).toMatchObject(head);
});
