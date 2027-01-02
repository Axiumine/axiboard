// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import { show, unmountAll } from '@/agents/testing/desktop';
import { DuoTabs } from '../DuoTabs';

// The two panes side by side: a sidebar and the tab beside it.

jest.mock('expo-router', () => ({ TabRouter: {}, withLayoutContext: (navigator: unknown) => navigator }));
jest.mock('expo-router/react-navigation', () => {
  // Made here: the navigator is made while the file's imports are read, before any constant of this file.
  const routeNames = ['projects', 'index'];
  const routes = routeNames.map((name) => ({ key: name, name }));
  return {
    CommonActions: { preload: () => ({}) },
    TabActions: { jumpTo: () => ({}) },
    createNavigatorFactory: (navigator: unknown) => () => ({ Navigator: navigator }),
    getHeaderTitle: () => '',
    Header: () => null,
    useNavigationState: () => true,
    useNavigationBuilder: () => ({
      state: { index: 1, routeNames, routes },
      navigation: { dispatch: () => {} },
      descriptors: Object.fromEntries(routes.map((route) => [route.key, { route, options: { headerShown: false }, render: () => null }])),
      NavigationContent: ({ children }: { children: React.ReactNode }) => children,
    }),
  };
});
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@/components/AppTabBar', () => ({ AppTabBar: () => null }));
jest.mock('@/computer/SideStrip', () => ({ SideStrip: () => null }));
jest.mock('@/computer/SideColumn', () => ({ SideColumn: () => null }));
jest.mock('@/computer/leave-screens', () => ({ leaveScreens: async () => true }));
jest.mock('@/layout/hinge', () => ({ hasSidebar: () => true, useHinge: () => ({ x: 360, width: 1 }) }));
jest.mock('@/layout/size', () => ({ useAreaWidth: () => 914 }));
jest.mock('@/projects/list-ui', () => ({ useListUi: () => 0 }));
jest.mock('@/shell/touch', () => ({ onTouch: () => ({}) }));
jest.mock('@/windows/open', () => ({ useBesideSidebar: () => false }));

describe('the tabs side by side', () => {
  afterEach(unmountAll);

  it('let the right pane give way where the screens have less than the window, never the sidebar', async () => {
    const screen = await show(<DuoTabs />);
    const panes = screen.container
      .queryAll((node) => node.type === 'View')
      .map((node) => StyleSheet.flatten(node.props.style as StyleProp<ViewStyle>))
      .filter((style) => style?.width !== undefined);
    expect(panes).toEqual([
      { width: 360, flexShrink: 0 },
      { width: 553, flexShrink: 1 },
    ]);
  });
});
