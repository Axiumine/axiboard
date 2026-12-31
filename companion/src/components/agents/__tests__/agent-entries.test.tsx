// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { pressLabel, pressText, textsOf } from '@/activity/testing/press';
import { desktop, hook, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import ProjectsScreen from '@/app/(tabs)/projects';
import ScheduleScreen from '@/app/schedule';
import SchedulesScreen from '@/app/schedules';
import { usePaletteCommands } from '@/palette/commands';

// The ways into the agents (the Projects tab, the palette), and what the scheduled tasks say of theirs.

const mockPush = jest.fn();
let mockParams: Record<string, string> = {};
let mockOnComputer = false;
let mockPlace: object | null = null;
jest.mock('expo-router', () => ({
  router: { push: (to: unknown) => mockPush(to), back: () => {}, canGoBack: () => false },
  Redirect: () => null,
  Stack: { Screen: () => null },
  Tabs: { Screen: ({ options }: { options: { headerRight?: () => React.ReactElement } }) => options.headerRight?.() ?? null },
  useLocalSearchParams: () => mockParams,
  useNavigation: () => ({ addListener: () => () => {}, isFocused: () => true }),
  useIsFocused: () => true,
}));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/projects/queries', () => ({ useProjectTree: () => ({ data: { projects: [] }, refetch: () => {} }), useProject: () => ({ project: undefined }), useProjectPlan: () => ({}), useMinute: () => 0, act: jest.fn() }));
jest.mock('@/shell/words', () => ({
  get ON_COMPUTER() {
    return mockOnComputer;
  },
}));
jest.mock('@/computer/SideAction', () => ({ SideAction: ({ label, onPress }: { label: string; onPress: () => void }) => jest.requireActual<typeof import('react')>('react').createElement('side', { accessibilityLabel: `side ${label}`, onPress }) }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('../../Sheet', () => ({ Sheet: () => null }));
jest.mock('@/components/ComputersLoading', () => ({ ComputersLoading: () => null }));
jest.mock('@/components/ComputerSwitcher', () => ({ ComputerSwitcher: () => null }));
jest.mock('@/components/ConnectionBanner', () => ({ ConnectionBanner: () => null }));
jest.mock('@/components/page/PageHeader', () => ({ PageHeader: () => null, PageButton: () => null }));
jest.mock('@/components/page/NewSessionFab', () => ({ NewSessionFab: () => null, FAB_ROOM: 0 }));
jest.mock('@/components/projects/OneListControls', () => ({ OneListControls: () => null }));
jest.mock('@/components/sessions/SessionList', () => ({ SessionList: () => null }));
jest.mock('@/components/DonateBox', () => ({ DonateBox: () => null }));
jest.mock('@/components/project/ProjectActions', () => ({ ProjectActions: () => null }));
jest.mock('@/components/PullRefresh', () => ({ usePullRefresh: () => undefined }));
jest.mock('@/components/reorder/Reorder', () => ({ ReorderProvider: ({ children }: { children: React.ReactNode }) => children, ReorderCell: () => null, ReorderItem: () => null }));
jest.mock('@/components/SessionActions', () => ({ SessionActions: () => null }));
jest.mock('@/processes/session-memory', () => ({ useSessionMemory: () => new Map() }));
jest.mock('@/store/donate', () => ({ useDonate: () => () => {}, useDonateBoxDue: () => false }));
jest.mock('@/sessions/useSessionSearch', () => ({ useSessionSearch: () => ({ query: '', setQuery: () => {}, search: '', searching: false, matchIds: null, excludedSessions: new Set(), excludedProjects: new Set(), leftOut: 0, leaveOut: () => {}, restore: () => {} }) }));
jest.mock('@/components/AppTabBar', () => ({ useAppTabs: () => [] }));
jest.mock('@/components/settings/SettingsSearch', () => ({ useSettingsEntries: () => ({ entries: [] }) }));
jest.mock('@/settings/queries', () => ({ useGlobalSettings: () => ({}) }));
jest.mock('@/settings/tabs', () => ({ settingsTabs: () => [] }));
jest.mock('@/sessions/useListData', () => ({ useListData: () => ({ sessions: [], facts: { live: {} } }) }));
jest.mock('@/notifications/dialogs', () => ({ useCenterDialogs: { getState: () => ({ openSend: () => {} }) } }));
jest.mock('@/projects/open-session', () => ({ openSessionFromTabs: () => {} }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) }));
jest.mock('@/components/composer/ScreenKeyboardSpacer', () => ({ ScreenKeyboardSpacer: () => null }));
jest.mock('@/components/schedules/ConditionFields', () => ({ ConditionFields: () => null, useCondition: () => ({ put: () => {}, forSave: () => null }) }));
jest.mock('@/components/schedules/ScheduleCalendar', () => ({ ScheduleCalendar: () => null }));
jest.mock('@/components/schedules/SessionSettings', () => ({
  SessionSettings: ({ place }: { place: object }) => {
    mockPlace = place;
    return null;
  },
}));

const task = (over: object) => ({ id: 'k', name: 'Nightly', prompt: 'Check', every: 'day', enabled: true, cwd: '/demo/shop', atHour: 3, atMinute: 0, ...over });

beforeEach(() => {
  newDesktop();
  mockPush.mockClear();
  mockParams = {};
  mockOnComputer = false;
  mockPlace = null;
  desktop.answers['get-projects'] = () => [];
  desktop.answers['get-harnesses'] = () => [];
});
afterEach(unmountAll);

describe('the Projects tab', () => {
  it('leaves them to the bar on a phone', async () => {
    const renderer = await show(<ProjectsScreen />);
    expect(await pressLabel(renderer, 'Agents')).toBe(false);
  });

  it('also has them at the side on a computer', async () => {
    mockOnComputer = true;
    const renderer = await show(<ProjectsScreen />);
    const side = renderer.container.queryAll((node) => node.props.accessibilityLabel === 'side Agents')[0];
    await act(async () => (side.props.onPress as () => void)());
    expect(mockPush).toHaveBeenCalledWith('/agents');
  });

  it('has no way to them on a computer without agents', async () => {
    desktop.methods.clear();
    mockOnComputer = true;
    const renderer = await show(<ProjectsScreen />);
    expect(renderer.container.queryAll((node) => /Agents/.test(String(node.props.accessibilityLabel)))).toEqual([]);
  });
});

describe('the command palette', () => {
  it('goes to the agents, only when the computer has them', async () => {
    const palette = await hook(usePaletteCommands);
    palette.current.commands.find((command) => command.id === 'app:agents')!.run();
    expect(mockPush).toHaveBeenCalledWith('/roster');
    desktop.methods.clear();
    await palette.again();
    expect(palette.current.commands.map((command) => command.id)).not.toContain('app:agents');
  });
});

describe('a scheduled task that runs as an agent', () => {
  it('says so in the list', async () => {
    desktop.answers['list-schedules'] = () => [task({ agentProfileId: 'a1', agentName: 'Night triage' })];
    const renderer = await show(<SchedulesScreen />);
    await settle();
    expect(textsOf(renderer).some((text) => text.includes('agent Night triage'))).toBe(true);
    expect(await pressText(renderer, 'Nightly')).toBe(true);
  });

  it('says so in its form, and asks for the settings of that agent', async () => {
    desktop.answers['list-schedules'] = () => [task({ agentProfileId: 'a1', agentName: 'Night triage', agentNote: 'wider' })];
    mockParams = { id: 'k' };
    const renderer = await show(<ScheduleScreen />);
    await settle();
    expect(textsOf(renderer)).toContain('Runs with agent Night triage. The agent of a task is chosen on the computer.');
    expect(mockPlace).toMatchObject({ cwd: '/demo/shop', agentProfileId: 'a1' });
  });

  it('asks as before for a task with none', async () => {
    desktop.answers['list-schedules'] = () => [task({})];
    mockParams = { id: 'k' };
    const renderer = await show(<ScheduleScreen />);
    await settle();
    expect(await pressText(renderer, 'no such text')).toBe(false);
    expect(mockPlace).not.toHaveProperty('agentProfileId');
  });
});
