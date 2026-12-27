// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { router } from 'expo-router';
import { createRoot } from 'test-renderer';

import { openInProject, PROJECT_ROUTE } from '@/projects/open-session';
import type { ProjectTab } from '@/projects/tabs';
import { useProjectUiStore } from '@/projects/ui-store';
import { useProjectTab, type ProjectNav } from '../useProjectTab';

// An Overview that is being composed is left, for another tab or a session, only once the user said what becomes of it.

let mockParams: { tab?: string } = {};
const mockSetParams = jest.fn<(params: object) => void>();
/** What waits for the answer. */
let mockHeld: { projectId: string; go: () => void }[] = [];

jest.mock('expo-router', () => ({
  router: { push: jest.fn() },
  useLocalSearchParams: () => mockParams,
  useNavigation: () => mockNavigation,
}));
jest.mock('expo-router/react-navigation', () => ({ CommonActions: { setParams: (params: object) => ({ type: 'SET_PARAMS', params }) }, TabActions: {} }));
jest.mock('@/overview/edit/leave', () => ({
  afterOverview: (projectId: string, go: () => void) => {
    mockHeld.push({ projectId, go });
  },
}));
jest.mock('@/store/connection', () => jest.requireActual('@/overview/testing/fake-connection'));

const mockNavigation = { setParams: mockSetParams };

function navOn(tab: ProjectTab): ProjectNav {
  mockParams = { tab };
  let nav: ProjectNav | null = null;
  function Page() {
    nav = useProjectTab('p', true);
    return null;
  }
  act(() => {
    createRoot().render(<Page />);
  });
  if (!nav) throw new Error('The page is not drawn');
  return nav;
}

const goes: [string, (nav: ProjectNav) => void, object][] = [
  ['another tab', (nav) => nav.selectTab('plan'), { tab: 'plan' }],
  ['a session', (nav) => nav.openSession('s1', 'terminal'), { tab: 'session', session: 's1', view: 'terminal' }],
];

beforeEach(() => {
  mockHeld = [];
  mockSetParams.mockClear();
  jest.mocked(router.push).mockClear();
  useProjectUiStore.setState({ byProject: {} } as never);
});

describe('from the Overview of the project page', () => {
  it.each(goes)('goes to %s once it is left', (_name, go, params) => {
    const nav = navOn('overview');
    act(() => go(nav));
    expect(mockSetParams).not.toHaveBeenCalled();
    expect(mockHeld.map(({ projectId }) => projectId)).toEqual(['p']);
    act(() => mockHeld[0]?.go());
    expect(mockSetParams.mock.calls).toEqual([[params]]);
  });

  it('stays on it with nothing to ask', () => {
    navOn('overview').selectTab('overview');
    expect(mockHeld).toEqual([]);
    expect(mockSetParams).toHaveBeenCalledWith({ tab: 'overview' });
  });
});

it.each(goes)('goes from another tab to %s at once', (_name, go, params) => {
  const nav = navOn('files');
  act(() => go(nav));
  expect(mockHeld).toEqual([]);
  expect(mockSetParams.mock.calls).toEqual([[params]]);
});

describe('a session opened from the lists', () => {
  const dispatch = jest.fn<(action: object) => void>();
  const stackAt = (id: string) => ({
    getState: () => ({
      index: 1,
      routeNames: [PROJECT_ROUTE],
      routes: [
        { key: 'tabs', name: '(tabs)' },
        { key: 'front', name: PROJECT_ROUTE, params: { id } },
      ],
    }),
    getParent: () => undefined,
    dispatch,
  });
  beforeEach(() => {
    dispatch.mockClear();
  });

  it('takes the place of the Overview of its project, in front beside the list, once that is left', () => {
    openInProject(stackAt('p'), 'p', 's1');
    expect(dispatch).not.toHaveBeenCalled();
    expect(mockHeld.map(({ projectId }) => projectId)).toEqual(['p']);
    mockHeld[0]?.go();
    expect(dispatch).toHaveBeenCalledWith({ type: 'SET_PARAMS', params: { tab: 'session', session: 's1' }, source: 'front' });
    expect(router.push).not.toHaveBeenCalled();
  });

  it('opens the page of its project over another one', () => {
    openInProject(stackAt('q'), 'p', 's1');
    expect(mockHeld).toEqual([]);
    expect(router.push).toHaveBeenCalledWith({ pathname: '/project/[id]', params: { id: 'p', tab: 'session', session: 's1' } });
  });
});
