// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act } from 'react';

import { pressLabel, pressText, textsOf } from '@/activity/testing/press';
import { asked, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { computer, row, type Screen, watchAlerts } from '@/agents/testing/roster-words';
import { FactoryAgents } from '@/components/agents/roster/FactoryAgents';
import { FixerAgent } from '@/components/agents/roster/FixerAgent';
import { ProjectDefaultAgent } from '@/components/agents/roster/ProjectDefaultAgent';
import { TrackDefaultAgent } from '@/components/agents/roster/TrackDefaultAgent';

jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@/layout/bottomInset', () => ({ useWindowInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);

type Saved = { id: string; name: string } | null;
const editable = (defaults: { project?: string | null; tracks?: Record<string, string>; saved?: { project: Saved; tracks: Record<string, Saved> } } = {}, roles: Record<string, string> = {}, over: Record<string, (params: any[]) => unknown> = {}) =>
  computer({
    'get-agent-profiles': () => [row(), row({ id: 'a2', name: 'Triage', approved: false })],
    'get-agent-defaults': () => ({ project: null, tracks: {}, ...defaults }),
    'set-agent-default': () => ({}),
    'get-agent-landing-settings': () => ({ roles }),
    'set-agent-project-role': () => ({}),
    ...over,
  });
const choose = async (screen: Screen, field: string, choice: string) => {
  await pressLabel(screen, field);
  await pressText(screen, choice);
  await settle();
};

beforeEach(newDesktop);
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

describe('the default agent of a project and of a track', () => {
  it('is picked in the project and in the track', async () => {
    editable();
    const project = await show(<ProjectDefaultAgent projectId="p" />);
    expect(textsOf(project)).toContain('Offered first by New session and Start. A track can pick its own.');
    await choose(project, 'Default agent: None', 'Reviewer');
    const track = await show(<TrackDefaultAgent projectId="p" trackId="t1" />);
    await choose(track, 'Default agent of the track: Project’s agent', 'Reviewer');
    expect(asked('set-agent-default')).toEqual([
      ['project', 'p', 'a1'],
      ['track', 't1', 'a1'],
    ]);
  });

  // A saved default that cannot start showed as None.
  it('shows a saved one that cannot start by its name, and takes it off with None', async () => {
    editable({ saved: { project: { id: 'a2', name: 'Triage' }, tracks: { t1: { id: 'gone', name: 'Old one' } } } });
    const project = await show(<ProjectDefaultAgent projectId="p" />);
    await choose(project, 'Default agent: Triage (cannot start)', 'Triage (cannot start)');
    expect(asked('set-agent-default')).toEqual([]);
    await choose(project, 'Default agent: Triage (cannot start)', 'None');
    const track = await show(<TrackDefaultAgent projectId="p" trackId="t1" />);
    await choose(track, 'Default agent of the track: Old one (cannot start)', 'Reviewer');
    expect(asked('set-agent-default')).toEqual([
      ['project', 'p', null],
      ['track', 't1', 'a1'],
    ]);
  });

  it('takes one off once while it is on its way, and says a refusal', async () => {
    const alerts = watchAlerts();
    let answer!: (value: object) => void;
    editable({ saved: { project: { id: 'a2', name: 'Triage' }, tracks: {} } }, {}, { 'set-agent-default': () => new Promise((resolve) => (answer = resolve)) });
    const screen = await show(<ProjectDefaultAgent projectId="p" />);
    await choose(screen, 'Default agent: Triage (cannot start)', 'None');
    expect(await pressLabel(screen, 'Default agent: Triage (cannot start)')).toBe(false);
    await act(async () => answer({ error: 'Not saved.' }));
    await settle();
    expect(alerts.last()).toEqual(['That did not work', 'Not saved.']);
    expect(asked('set-agent-default')).toHaveLength(1);
  });

  it('is not shown by a computer from before', async () => {
    computer({ 'get-agent-defaults': () => ({ project: null, tracks: {} }) });
    expect(textsOf(await show(<ProjectDefaultAgent projectId="p" />))).toEqual([]);
    expect(textsOf(await show(<TrackDefaultAgent projectId="p" trackId="t1" />))).toEqual([]);
  });
});

describe('the fixer and the reviewers of the factory', () => {
  it('saves the fixer’s agent, a plain session being none', async () => {
    editable({}, { fixer: 'a1' });
    const screen = await show(<FixerAgent projectId="p" />);
    await choose(screen, 'Fixer › Agent: Reviewer', 'A plain session');
    expect(asked('set-agent-project-role')).toEqual([['p', 'fixer', null]]);
  });

  it('saves each reviewer under its own role', async () => {
    editable();
    const screen = await show(<FactoryAgents projectId="p" />);
    for (const label of ['Code review', 'Security review', 'UX review', 'UI review']) await choose(screen, `${label}: add agent: No agent`, 'Reviewer');
    expect(asked('set-agent-project-role')).toEqual(['code', 'security', 'ux', 'ui'].map((role) => ['p', `factory:${role}`, 'a1']));
  });

  it('are not shown by a computer from before', async () => {
    expect(textsOf(await show(<FactoryAgents projectId="p" />))).toEqual([]);
    expect(textsOf(await show(<FixerAgent projectId="p" />))).toEqual([]);
  });
});
