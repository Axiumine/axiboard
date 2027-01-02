// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, type ComponentType, type ReactNode } from 'react';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { useReloadHolds } from '@/app-theme/holds';
import { hearAlerts } from '@/overview/testing/page';
import { SideTabs } from '../SideTabs';

// A tab of the workspace takes the place of the screens over it: not while an Overview there is composed and stays.

const mockDispatch = jest.fn<(action: object) => void>();
const mockRouter = { canDismiss: jest.fn(() => true), dismissAll: jest.fn() };
let mockIsLeft: boolean;
const mockLeave = jest.fn(async () => mockIsLeft);
let mockPick: (name: string) => void = () => {};
let mockFirst = 'projects';
let mockSaved: string | undefined;

jest.mock('expo-router', () => ({
  get router() {
    return mockRouter;
  },
  TabRouter: {},
  withLayoutContext: (navigator: unknown) => navigator,
}));
jest.mock('expo-router/react-navigation', () => ({
  CommonActions: { preload: (name: string) => ({ preload: name }) },
  TabActions: { jumpTo: (name: string) => ({ jumpTo: name }) },
  createNavigatorFactory: (Navigator: unknown) => () => ({ Navigator }),
  Header: () => null,
  getHeaderTitle: () => '',
  useNavigationBuilder: () => ({
    state: { index: 0, routes: [{ key: mockFirst, name: mockFirst }], routeNames: ['projects', 'stats'] },
    navigation: { dispatch: mockDispatch },
    descriptors: { [mockFirst]: { options: {}, route: { name: mockFirst }, render: () => null } },
    NavigationContent: ({ children }: { children: ReactNode }) => children,
  }),
}));
jest.mock('@/overview/edit/leave', () => ({ leaveOverviews: () => mockLeave() }));
jest.mock('@/store/prefs', () => ({ loadPrefs: () => ({ sideTab: mockSaved }), savePrefs: () => {} }));
jest.mock('../SideColumn', () => ({ SideColumn: () => null }));
jest.mock('../SideStrip', () => ({
  SideStrip: ({ onTab }: { onTab: (name: string) => void }) => {
    mockPick = onTab;
    return null;
  },
}));

const Tabs = SideTabs as unknown as ComponentType<object>;
const pick = async (name: string) => {
  await act(async () => {
    mockPick(name);
  });
  return mockDispatch.mock.calls.some(([action]) => 'jumpTo' in action && action.jumpTo === name);
};

beforeEach(async () => {
  jest.restoreAllMocks();
  mockIsLeft = true;
  mockFirst = 'projects';
  mockRouter.canDismiss = jest.fn(() => true);
  for (const mock of [mockDispatch, mockRouter.dismissAll, mockLeave]) mock.mockClear();
  useReloadHolds.setState({ count: 0 });
  await act(async () => {
    createRoot().render(<Tabs />);
  });
});

describe('a tab of the workspace, with screens over it', () => {
  it('closes them once the Overviews there are left', async () => {
    expect(await pick('stats')).toBe(true);
    expect(mockLeave).toHaveBeenCalledTimes(1);
    expect(mockRouter.dismissAll).toHaveBeenCalledTimes(1);
  });

  it('leaves everything as it is when one stays, and asks nothing else', async () => {
    const alerts = hearAlerts();
    mockIsLeft = false;
    useReloadHolds.setState({ count: 1 });
    expect(await pick('stats')).toBe(false);
    expect(mockRouter.dismissAll).not.toHaveBeenCalled();
    expect(alerts.told).toEqual([]);
  });

  it('asks still about other unsaved edits', async () => {
    const alerts = hearAlerts();
    useReloadHolds.setState({ count: 1 });
    expect(await pick('stats')).toBe(false);
    expect(alerts.texts()).toEqual(['Leave this screen?: It has edits that were not saved. They are lost when it closes.']);
    await act(async () => {
      alerts.press('Leave');
    });
    expect(mockRouter.dismissAll).toHaveBeenCalledTimes(1);
  });
});

it('asks nothing for a list of the sidebar, nor with no screen over the workspace', async () => {
  expect(await pick('projects')).toBe(true);
  mockRouter.canDismiss = jest.fn(() => false);
  expect(await pick('stats')).toBe(true);
  expect(mockLeave).not.toHaveBeenCalled();
  expect(mockRouter.dismissAll).not.toHaveBeenCalled();
});

// The app starts on the Terminals, a page: a computer goes on to the list used last.
it.each([
  [undefined, 'projects'],
  ['index', 'projects'],
  ['plans', 'opened'],
  ['opened', 'opened'],
])('opens on the list saved as %s', async (saved, list) => {
  mockFirst = 'index';
  mockSaved = saved;
  mockDispatch.mockClear();
  await act(async () => {
    createRoot().render(<Tabs />);
  });
  expect(mockDispatch).toHaveBeenCalledWith({ jumpTo: list });
});
