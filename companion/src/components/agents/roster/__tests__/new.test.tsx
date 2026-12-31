// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act } from 'react';

import { pressText, textsOf } from '@/activity/testing/press';
import { clearHandoffs, putHandoff } from '@/agents/handoff';
import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { computer, later, nav, propsOf, resetNav, tapTwice, type, watchAlerts } from '@/agents/testing/roster-words';
import NewAgentRoute from '@/app/agents/new';

jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('expo-router', () => jest.requireActual<typeof import('@/agents/testing/roster-words')>('@/agents/testing/roster-words').expoRouter);
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/components/ConnectionBanner', () => ({ ConnectionBanner: () => null }));
jest.mock('@/components/composer/ScreenKeyboardSpacer', () => ({ ScreenKeyboardSpacer: () => null }));
jest.mock('@/app-theme/holds', () => ({ useReloadHold: () => {} }));

const templates = () => [{ id: 't1', name: 'Tester', text: 'Writes the tests', icon: 'check', color: 'green' }];
const editable = (over: Record<string, (params: any[]) => unknown> = {}) => computer({ 'create-agent-profile': () => ({ id: 'new' }), 'get-agent-templates': templates, ...over });

beforeEach(() => {
  newDesktop();
  resetNav();
  clearHandoffs();
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

describe('the ways to a new agent', () => {
  it('offers the computer’s: blank, described, from a project, imported, and the ready ones', async () => {
    editable();
    const screen = await show(<NewAgentRoute />);
    expect(textsOf(screen)).toEqual(['Blank agent', 'Describe it, Axiboard writes it…', 'From this project…', 'Import an agent or a subagent…', 'Start from', 'Tester', 'Writes the tests']);
    await pressText(screen, 'Describe it, Axiboard writes it…');
    expect(nav.replace).toHaveBeenLastCalledWith({ pathname: '/agents/learn', params: { mode: 'describe' } });
    await pressText(screen, 'From this project…');
    expect(nav.replace).toHaveBeenLastCalledWith({ pathname: '/agents/learn', params: { mode: 'project' } });
    await pressText(screen, 'Import an agent or a subagent…');
    expect(nav.replace).toHaveBeenLastCalledWith('/agents/import');
    expect(asked('create-agent-profile')).toEqual([]);
  });

  it('makes a blank one once and shows its Settings', async () => {
    editable();
    const screen = await show(<NewAgentRoute />);
    await tapTwice(screen, 'Blank agent');
    expect(asked('create-agent-profile')).toEqual([[{}]]);
    expect(nav.replace.mock.calls).toEqual([[{ pathname: '/agents/[id]', params: { id: 'new', tab: 'settings' } }]]);
  });

  it('makes one from a ready one by its id alone', async () => {
    editable();
    const screen = await show(<NewAgentRoute />);
    await pressText(screen, 'Tester');
    await settle();
    expect(asked('create-agent-profile')).toEqual([[{ templateId: 't1' }]]);
  });

  // An agent made late replaced whatever screen the user had moved to.
  it('does not take over another screen when the answer comes late', async () => {
    const answer = later();
    editable({ 'create-agent-profile': () => answer.promise });
    const screen = await show(<NewAgentRoute />);
    await pressText(screen, 'Blank agent');
    nav.focused = false;
    await act(async () => answer.give({ id: 'new' }));
    await settle();
    expect(nav.replace).not.toHaveBeenCalled();
  });

  it('goes nowhere when it is refused, says why, and can try again', async () => {
    const alerts = watchAlerts();
    editable({ 'create-agent-profile': () => ({ error: 'Too many agents.' }) });
    const screen = await show(<NewAgentRoute />);
    await pressText(screen, 'Blank agent');
    await settle();
    expect(alerts.last()).toEqual(['That did not work', 'Too many agents.']);
    expect(nav.replace).not.toHaveBeenCalled();
    await pressText(screen, 'Blank agent');
    await settle();
    expect(asked('create-agent-profile')).toHaveLength(2);
  });

  it('turns while the ready ones are read, and offers the rest without them', async () => {
    editable({ 'get-agent-templates': () => new Promise(() => {}) });
    let screen = await show(<NewAgentRoute />);
    expect(screen.container.queryAll((node) => node.type === 'ActivityIndicator')).toHaveLength(1);
    newDesktop();
    editable({ 'get-agent-templates': () => ({ error: 'no' }) });
    screen = await show(<NewAgentRoute />);
    expect(textsOf(screen)).toContain('Blank agent');
    expect(textsOf(screen)).not.toContain('Start from');
  });

  it('offers nothing with a computer from before, or offline', async () => {
    let screen = await show(<NewAgentRoute />);
    expect(textsOf(screen)).toEqual(['New agents are made in Axiboard on the computer.']);
    desktop.state.status = { state: 'offline' };
    screen = await show(<NewAgentRoute />);
    expect(textsOf(screen)).toEqual(['The computer is not connected.']);
  });
});

describe('an agent a model proposed', () => {
  const proposed = () => putHandoff('agentDraft', { name: 'Basket keeper', role: 'Keeps the basket', instructions: 'Check totals.' });

  it('is corrected and sent once, with what is on screen', async () => {
    const answer = later();
    editable({ 'create-agent-profile': () => answer.promise });
    proposed();
    const screen = await show(<NewAgentRoute />);
    expect(propsOf(screen, 'Instructions', 'onChangeText')!.maxLength).toBe(20_000);
    await type(screen, 'Name', 'Totals keeper');
    await type(screen, 'What it is for', 'Keeps totals');
    await type(screen, 'Instructions', 'Check every total.');
    expect(nav.leave).not.toBeNull();
    await tapTwice(screen, 'Create agent');
    await act(async () => answer.give({ id: 'new' }));
    await settle();
    expect(asked('create-agent-profile')).toEqual([[{ name: 'Totals keeper', role: 'Keeps totals', instructions: 'Check every total.' }]]);
    expect(nav.replace).toHaveBeenCalledWith({ pathname: '/agents/[id]', params: { id: 'new', tab: 'settings' } });
    expect(nav.leave).toBeNull();
  });

  it('keeps what was written when it is refused', async () => {
    editable({ 'create-agent-profile': () => ({ error: 'That name is taken.' }) });
    proposed();
    const screen = await show(<NewAgentRoute />);
    await type(screen, 'Name', 'Totals keeper');
    await pressText(screen, 'Create agent');
    await settle();
    expect(textsOf(screen)).toContain('That name is taken.');
    expect(propsOf(screen, 'Name', 'onChangeText')!.value).toBe('Totals keeper');
    expect(nav.replace).not.toHaveBeenCalled();
  });

  it('asks before it is left unsaved', async () => {
    const alerts = watchAlerts();
    editable();
    proposed();
    await show(<NewAgentRoute />);
    const repeat = jest.fn();
    nav.leave!({ repeat });
    expect(alerts.last()[0]).toBe('Discard what you wrote and did not save?');
    expect(repeat).not.toHaveBeenCalled();
    await alerts.press('Discard');
    expect(repeat).toHaveBeenCalledTimes(1);
  });
});
