// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { pressLabel, pressText, textsOf } from '@/activity/testing/press';
import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { computer, figures, nav, profile, propsOf, resetNav, row, watchAlerts } from '@/agents/testing/roster-words';
import { AgentHeader } from '@/components/agents/roster/AgentHeader';
import type { AgentProfile, AgentProfileRow } from '@axiboard/shared/agent-profile';

jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@/layout/bottomInset', () => ({ useWindowInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-router', () => jest.requireActual<typeof import('@/agents/testing/roster-words')>('@/agents/testing/roster-words').expoRouter);
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/store/prefs', () => ({ loadPrefs: () => ({}), savePrefs: () => {} }));
jest.mock('@/components/agents/actions/ScheduleAgentButton', () => ({ ScheduleAgentButton: () => null }));
jest.mock('@/components/agents/ask/AskAgentButton', () => ({ AskAgentButton: () => null }));
jest.mock('@/components/agents/away/HandOverAgentButton', () => ({ HandOverAgentButton: () => null }));

const tabs: string[] = [];
beforeEach(() => {
  newDesktop();
  resetNav();
  tabs.length = 0;
  computer({ 'get-claude-accounts': () => ({ accounts: [{ id: '/work', label: 'Work' }] }), 'update-agent-profile': () => profile(), 'duplicate-agent-profile': () => ({ id: 'a9' }), 'delete-agent-profile': () => ({ pausedSchedules: 0 }) });
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

const head = (over: Partial<AgentProfile> = {}, tab: 'overview' | 'memory' = 'memory', itsRow?: AgentProfileRow) => show(<AgentHeader profile={profile(over)} row={itsRow} tab={tab} onTab={(next) => tabs.push(next)} />);

describe('the head of an agent', () => {
  it('says its state, what it runs on and its account, which leads to Settings', async () => {
    const screen = await head({ model: 'opus', effort: 'high', claudeConfigDir: '/work' }, 'memory', row({ figures: figures({ attention: 1 }) }));
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['Reviewer', 'Needs you', 'Reads the changes', 'Claude Code · opus · high', 'Work']));
    await pressLabel(screen, 'Account: Work');
    expect(tabs).toEqual(['settings']);
  });

  it('says Awaiting when an open session of it waits for something else than you', async () => {
    desktop.answers['get-projects'] = () => [{ sessions: [{ sessionId: 's1', agentId: profile().id }] }];
    desktop.state.live = { s1: { awaiting: { since: 1, until: 2, for: [{ kind: 'time', at: 2 }] } } };
    const screen = await head({}, 'memory', row({ figures: figures({ running: 1 }) }));
    expect(textsOf(screen)).toContain('Awaiting');
    desktop.state.live = {};
  });

  it('says Automatic, a folder it does not know, and the login of another CLI', async () => {
    expect(textsOf(await head())).toEqual(expect.arrayContaining(['Claude Code · default model', 'Automatic account', 'Ready']));
    expect(textsOf(await head({ claudeConfigDir: '/gone' }))).toContain('/gone');
    expect(textsOf(await head({ cli: 'codex', role: '' }))).toContain('Codex login');
  });

  it('starts a New session, and none with one that cannot', async () => {
    const screen = await head();
    await pressText(screen, 'New session');
    expect(nav.push).toHaveBeenLastCalledWith({ pathname: '/new', params: { agent: 'a1' } });
    expect(textsOf(screen)).not.toContain('Start session');
    const unread = await head({ approved: false });
    expect(await pressText(unread, 'New session')).toBe(false);
    await pressText(unread, 'Not approved: read it and approve it on Overview');
    expect(tabs).toEqual(['overview']);
  });

  it('does not point to Overview from Overview', async () => {
    expect(textsOf(await head({ approved: false }, 'overview'))).not.toContain('Not approved: read it and approve it on Overview');
  });

  it('changes icon and color from its mark, one field at a time', async () => {
    const screen = await head();
    await pressLabel(screen, 'Icon and color');
    expect(propsOf(screen, 'gear')!.accessibilityState).toEqual({ selected: false });
    await pressLabel(screen, 'gear');
    await settle();
    await pressLabel(screen, 'red');
    await settle();
    expect(asked('update-agent-profile')).toEqual([
      ['a1', { icon: 'gear' }],
      ['a1', { color: 'red' }],
    ]);
    await pressText(screen, 'Done');
    expect(propsOf(screen, 'gear')).toBeUndefined();
  });

  it('has Duplicate, Export, Archive and Delete under More, and goes back after a delete', async () => {
    const alerts = watchAlerts();
    const screen = await head();
    await pressLabel(screen, 'More');
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['Duplicate', 'Export…', 'Archive', 'Delete…']));
    await pressText(screen, 'Delete…');
    await alerts.press('Delete');
    expect(nav.back).toHaveBeenCalledTimes(1);
  });

  it('goes to the list after a delete when there is nothing to go back to', async () => {
    const alerts = watchAlerts();
    nav.canGoBack = false;
    const screen = await head();
    await pressLabel(screen, 'More');
    await pressText(screen, 'Delete…');
    await alerts.press('Delete');
    expect(nav.replace).toHaveBeenCalledWith('/roster');
  });
});
