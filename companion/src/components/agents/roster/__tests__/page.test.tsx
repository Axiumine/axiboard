// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act } from 'react';
import { Keyboard, Platform } from 'react-native';

import { pressLabel, pressText, textsOf } from '@/activity/testing/press';
import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { computer, figures, nav, profile, resetNav, row, type Screen, watchAlerts } from '@/agents/testing/roster-words';
import { hasDraft, setDraft } from '@/agents/words/drafts';
import AgentScreen from '@/app/agents/[id]';

let mockTyping = false;
let mockHeight = 800;
jest.mock('react-native-keyboard-controller', () => ({ ...jest.requireActual<object>('react-native-keyboard-controller/jest'), useKeyboardState: (pick: (state: { isVisible: boolean; height: number }) => unknown) => pick({ isVisible: mockTyping, height: mockTyping ? 300 : 0 }) }));
jest.mock('@/layout/size', () => ({ ...jest.requireActual<object>('@/layout/size'), useWindowHeight: () => mockHeight }));
jest.mock('@/layout/bottomInset', () => ({ useWindowInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-router', () => jest.requireActual<typeof import('@/agents/testing/roster-words')>('@/agents/testing/roster-words').expoRouter);
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/components/ConnectionBanner', () => ({ ConnectionBanner: () => null }));
jest.mock('@/components/composer/ScreenKeyboardSpacer', () => ({ ScreenKeyboardSpacer: () => null }));
jest.mock('expo-secure-store', () => ({ getItemAsync: async () => null, setItemAsync: async () => {} }));
jest.mock('@/store/prefs', () => ({ loadPrefs: () => ({}), savePrefs: () => {} }));
jest.mock('@/projects/queries', () => ({ useProjectTree: () => ({ data: { projects: [] } }) }));

// The tabs and buttons of the other areas, and the tabs that have tests of their own: each says which one it is.
const mockBuilt: string[] = [];
function mockTab(name: string) {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  const { useEffect } = jest.requireActual<typeof import('react')>('react');
  return function Stub() {
    useEffect(() => void mockBuilt.push(name), []);
    return <Text>{`[${name}]`}</Text>;
  };
}
jest.mock('@/components/agents/actions/ActionsTab', () => ({ ActionsTab: mockTab('actions') }));
jest.mock('@/components/agents/away/TrialsTab', () => ({ TrialsTab: mockTab('trials') }));
jest.mock('@/components/agents/knowledge/MemoryTab', () => ({ MemoryTab: mockTab('memory') }));
jest.mock('@/components/agents/knowledge/SkillsTab', () => ({ SkillsTab: mockTab('skills') }));
jest.mock('@/components/agents/roster/SessionsTab', () => ({ SessionsTab: mockTab('sessions') }));
jest.mock('@/components/agents/roster/SettingsTab', () => ({ SettingsTab: mockTab('settings') }));
jest.mock('@/components/agents/words/InstructionsTab', () => ({ InstructionsTab: mockTab('instructions') }));
jest.mock('@/components/agents/words/OverviewTab', () => ({ OverviewTab: mockTab('overview') }));
jest.mock('@/components/agents/actions/ScheduleAgentButton', () => ({ ScheduleAgentButton: () => null }));
jest.mock('@/components/agents/ask/AskAgentButton', () => ({ AskAgentButton: () => null }));
jest.mock('@/components/agents/away/HandOverAgentButton', () => ({ HandOverAgentButton: () => null }));

const editable = (over: Record<string, (params: any[]) => unknown> = {}) =>
  computer({
    'create-agent-profile': () => ({ id: 'new' }),
    'get-agent-profile': () => profile(),
    'get-agent-profiles': () => [row({ figures: figures({ memory: 3, sessions: 12 }) })],
    'get-claude-accounts': () => ({ accounts: [{ id: '/work', label: 'Work' }] }),
    'update-agent-profile': () => profile(),
    'delete-agent-profile': () => ({ pausedSchedules: 0 }),
    ...over,
  });

beforeEach(() => {
  newDesktop();
  resetNav();
  nav.params = { id: 'a1' };
  mockBuilt.length = 0;
  mockTyping = false;
  mockHeight = 800;
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
  Platform.OS = 'ios';
});

const shown = (screen: Screen) => textsOf(screen).filter((text) => text.startsWith('['));
/** Whether the view with this text is out of sight. */
function isHidden(screen: Screen, text: string): boolean {
  type Fiber = { memoizedProps?: { style?: unknown }; return: Fiber | null };
  let at = screen.container.queryAll((node) => node.type === 'Text' && node.children.join('') === text)[0]!.unstable_fiber as unknown as Fiber | null;
  for (; at; at = at.return) if (JSON.stringify(at.memoizedProps?.style ?? null).includes('"display":"none"')) return true;
  return false;
}

describe('the page of an agent', () => {
  it('has the eight tabs of the computer with their figures, Overview first', async () => {
    editable();
    const screen = await show(<AgentScreen />);
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['Overview', 'Instructions', 'Memory', 'Skills', 'Actions', 'Trials', 'Sessions', 'Settings', '3', '12']));
    expect(shown(screen)).toEqual(['[overview]']);
    expect(nav.titles.at(-1)).toBe('Reviewer');
    expect(asked('get-agent-profile')).toEqual([['a1']]);
  });

  it('builds a tab when first visited, keeps it, and says it in the address', async () => {
    editable();
    const dismiss = jest.spyOn(Keyboard, 'dismiss');
    const screen = await show(<AgentScreen />);
    await pressText(screen, 'Memory');
    await pressText(screen, 'Skills');
    await pressText(screen, 'Memory');
    expect(mockBuilt).toEqual(['overview', 'memory', 'skills']);
    expect([isHidden(screen, '[memory]'), isHidden(screen, '[skills]'), isHidden(screen, '[overview]')]).toEqual([false, true, true]);
    expect(nav.setParams.mock.calls.map((call) => call[0])).toEqual([{ tab: 'memory' }, { tab: 'skills' }, { tab: 'memory' }]);
    expect(dismiss).toHaveBeenCalledTimes(3);
  });

  it('shows the tab of the address, and another when the address asks again', async () => {
    editable();
    nav.params = { id: 'a1', tab: 'trials' };
    const screen = await show(<AgentScreen />);
    expect(shown(screen)).toEqual(['[trials]']);
    nav.params = { id: 'a1', tab: 'sessions' };
    await screen.again(<AgentScreen />);
    expect(isHidden(screen, '[sessions]')).toBe(false);
    nav.params = { id: 'a1', tab: 'nonsense' };
    await screen.again(<AgentScreen />);
    expect(isHidden(screen, '[overview]')).toBe(false);
  });

  // Found on Android held sideways: with the keyboard up no room was left for the field.
  it('takes the head away while typing, and the tab bar too in a low window', async () => {
    editable();
    const screen = await show(<AgentScreen />);
    expect([isHidden(screen, 'Reviewer'), isHidden(screen, 'Memory')]).toEqual([false, false]);
    mockTyping = true;
    await screen.again(<AgentScreen />);
    expect([isHidden(screen, 'Reviewer'), isHidden(screen, 'Memory')]).toEqual([true, false]);
    mockHeight = 400;
    await screen.again(<AgentScreen />);
    expect([isHidden(screen, 'Reviewer'), isHidden(screen, 'Memory')]).toEqual([true, true]);
    mockTyping = false;
    await screen.again(<AgentScreen />);
    expect([isHidden(screen, 'Reviewer'), isHidden(screen, 'Memory')]).toEqual([false, false]);
  });

  it('waits, says it is gone, says the refusal, or says it is offline, and shows no tab', async () => {
    editable({ 'get-agent-profile': () => new Promise(() => {}) });
    let screen = await show(<AgentScreen />);
    expect(screen.container.queryAll((node) => node.type === 'ActivityIndicator')).toHaveLength(1);
    expect(textsOf(screen)).toEqual([]);
    for (const [answer, words] of [
      [() => null, 'This agent is gone.'],
      [() => ({ error: 'Not for this device.' }), 'Not for this device.'],
    ] as const) {
      newDesktop();
      editable({ 'get-agent-profile': answer });
      screen = await show(<AgentScreen />);
      expect(textsOf(screen)).toEqual([words]);
      expect(nav.titles.at(-1)).toBe('Agent');
    }
    newDesktop();
    editable();
    desktop.state.status = { state: 'offline' };
    screen = await show(<AgentScreen />);
    expect(textsOf(screen)).toEqual(['The computer is not connected.']);
  });

  it('is the page as it was with a computer from before', async () => {
    desktop.answers['get-agent-page'] = () => ({ agent: { id: 'a1', name: 'Reviewer', slug: 'r', role: '', cli: 'claude', icon: 'search', color: 'blue', running: 0, model: '', effort: '' }, sessions: [], total: 0 });
    const screen = await show(<AgentScreen />);
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['Start session', 'Instructions, memory and permissions are changed on the computer.']));
    expect(textsOf(screen)).not.toContain('Overview');
    expect(asked('get-agent-profile')).toEqual([]);
  });
});

describe('leaving the page with instructions not saved', () => {
  const leave = async () => {
    const repeat = jest.fn();
    await act(async () => nav.leave!({ repeat }));
    await settle();
    return repeat;
  };

  it('asks nothing when nothing was written', async () => {
    editable();
    await show(<AgentScreen />);
    expect(nav.leave).toBeNull();
  });

  it('asks on whichever tab the page was opened', async () => {
    const alerts = watchAlerts();
    editable();
    setDraft('a1', 'New.', 'Read the diff.');
    nav.params = { id: 'a1', tab: 'memory' };
    await show(<AgentScreen />);
    const repeat = await leave();
    expect(alerts.last()).toEqual(['Do you want to save the changes you made to the instructions of Reviewer?', "Your changes will be lost if you don't save them."]);
    await alerts.press('Cancel');
    expect([repeat.mock.calls.length, hasDraft('a1')]).toEqual([0, true]);
    await leave();
    await alerts.press("Don't Save");
    expect(hasDraft('a1')).toBe(false);
  });

  // Android cuts a title after two lines, and the agent's name was lost.
  it('puts the question in the message on Android, and saves before leaving', async () => {
    Platform.OS = 'android';
    const alerts = watchAlerts();
    editable();
    setDraft('a1', 'New.', 'Read the diff.');
    await show(<AgentScreen />);
    const repeat = await leave();
    expect(alerts.last()[0]).toBe('Unsaved changes');
    expect(alerts.last()[1]).toContain('instructions of Reviewer?');
    await alerts.press('Save');
    expect(asked('update-agent-profile')).toEqual([['a1', { instructions: 'New.' }]]);
    expect(repeat).toHaveBeenCalledTimes(1);
  });

  it('stays when the save is refused', async () => {
    const alerts = watchAlerts();
    editable({ 'update-agent-profile': () => ({ error: 'Too long.' }) });
    setDraft('a1', 'New.', 'Read the diff.');
    await show(<AgentScreen />);
    const repeat = await leave();
    await alerts.press('Save');
    expect([repeat.mock.calls.length, hasDraft('a1')]).toEqual([0, true]);
  });

  it('asks nothing for an agent just deleted from its page', async () => {
    const alerts = watchAlerts();
    editable();
    setDraft('a1', 'New.', 'Read the diff.');
    const screen = await show(<AgentScreen />);
    const held = nav.leave!;
    await pressLabel(screen, 'More');
    await pressText(screen, 'Delete…');
    await alerts.press('Delete');
    expect(nav.back).toHaveBeenCalledTimes(1);
    const repeat = jest.fn();
    held({ repeat });
    expect(repeat).toHaveBeenCalledTimes(1);
    expect(alerts.spy).toHaveBeenCalledTimes(1);
  });
});
