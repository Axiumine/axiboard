// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { StyleSheet, type StyleProp, type ViewStyle } from 'react-native';

import { pressLabel } from '@/activity/testing/press';
import { desktop, newDesktop, show, unmountAll } from '@/agents/testing/desktop';
import TerminalsScreen from '@/app/(tabs)';
import ProjectsScreen from '@/app/(tabs)/projects';

// The frame of the tabs on a phone turned on its side: what keeps clear of the status bar, and where New session is.

const mockPush = jest.fn();
let mockWindows = false;
let mockHeight = 900;
jest.mock('expo-router', () => ({
  router: { push: (to: unknown) => mockPush(to), back: () => {}, canGoBack: () => false },
  Redirect: () => null,
  useNavigation: () => ({ addListener: () => () => {}, isFocused: () => true }),
  useIsFocused: () => true,
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 24, bottom: 0, left: 0, right: 0 }) }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/layout/size', () => ({ ...jest.requireActual<object>('@/layout/size'), useWindowHeight: () => mockHeight }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/windows/open', () => ({ useBesideSidebar: () => mockWindows, useCanOpenWindows: () => mockWindows }));
jest.mock('@/windows/session-windows', () => ({ useShownSessions: () => ({ onShown: () => {}, toOpen: [] }) }));
jest.mock('@/components/sessions/OverviewPage', () => ({ OverviewPage: () => null }));
jest.mock('@/components/page/PageHeader', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return {
    PageHeader: ({ children }: { children?: React.ReactNode }) => children ?? null,
    PageButton: ({ label, onPress }: { label: string; onPress: () => void }) => createElement('button', { accessibilityLabel: label, onPress }),
  };
});
jest.mock('@/components/page/NewSessionFab', () => ({ NewSessionFab: () => jest.requireActual<typeof import('react')>('react').createElement('fab', { accessibilityLabel: 'floating button' }) }));
jest.mock('@/projects/queries', () => ({ useProjectTree: () => ({ data: { projects: [] }, refetch: () => {} }), useMinute: () => 0, act: jest.fn() }));
jest.mock('../../Sheet', () => ({ Sheet: () => null }));
jest.mock('@/components/ComputersLoading', () => ({ ComputersLoading: () => null }));
jest.mock('@/components/ComputerSwitcher', () => ({ ComputerSwitcher: () => null }));
jest.mock('@/components/ConnectionBanner', () => ({ ConnectionBanner: () => null }));
jest.mock('@/components/projects/OneListControls', () => ({ OneListControls: () => null }));
jest.mock('@/components/sessions/SessionList', () => ({ SessionList: () => null }));
jest.mock('@/components/needs/SideNeeds', () => ({ SideNeeds: () => null }));
jest.mock('@/components/DonateBox', () => ({ DonateBox: () => null }));
jest.mock('@/components/project/ProjectActions', () => ({ ProjectActions: () => null }));
jest.mock('@/components/PullRefresh', () => ({ usePullRefresh: () => undefined }));
jest.mock('@/components/reorder/Reorder', () => ({ ReorderProvider: ({ children }: { children: React.ReactNode }) => children, ReorderCell: () => null, ReorderItem: () => null }));
jest.mock('@/components/SessionActions', () => ({ SessionActions: () => null }));
jest.mock('@/processes/session-memory', () => ({ useSessionMemory: () => new Map() }));
jest.mock('@/store/donate', () => ({ useDonate: () => () => {}, useDonateBoxDue: () => false }));
jest.mock('@/sessions/useSessionSearch', () => ({ useSessionSearch: () => ({ query: '', setQuery: () => {}, search: '', searching: false, matchIds: null, excludedSessions: new Set(), excludedProjects: new Set(), leftOut: 0, leaveOut: () => {}, restore: () => {} }) }));
jest.mock('@/projects/open-session', () => ({ openSessionFromTabs: () => {} }));

type Screen = Awaited<ReturnType<typeof show>>;
const count = (screen: Screen, label: string) => screen.container.queryAll((node) => node.props.accessibilityLabel === label).length;
/** The room the whole screen leaves at its top. */
const topRoom = (screen: Screen) => StyleSheet.flatten(screen.container.queryAll((node) => node.type === 'View')[0]!.props.style as StyleProp<ViewStyle>)?.paddingTop;

beforeEach(() => {
  newDesktop();
  mockPush.mockClear();
  mockWindows = false;
  mockHeight = 900;
  desktop.answers['get-projects'] = () => [];
});
afterEach(unmountAll);

describe('the Terminals tab', () => {
  it('keeps clear of the status bar beside a sidebar, where no header is over it', async () => {
    mockWindows = true;
    expect(topRoom(await show(<TerminalsScreen />))).toBe(24);
  });

  it('leaves that to its header on a phone', async () => {
    expect(topRoom(await show(<TerminalsScreen />))).toBeUndefined();
  });
});

describe('New session on the Projects tab', () => {
  it('floats over the list of a tall window', async () => {
    const screen = await show(<ProjectsScreen />);
    expect([count(screen, 'floating button'), count(screen, 'New session')]).toEqual([1, 0]);
  });

  it('is in the header of a low one, where it would cover the search and the sort', async () => {
    mockHeight = 360;
    const screen = await show(<ProjectsScreen />);
    expect([count(screen, 'floating button'), count(screen, 'New session')]).toEqual([0, 1]);
    await pressLabel(screen, 'New session');
    expect(mockPush).toHaveBeenCalledWith('/new');
  });
});
