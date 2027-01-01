// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Agents & Squads on a device: the squads with their menu, the agents that sessions can call, and the files.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { textsOf } from '@/activity/testing/press';
import { agentStaleKeys } from '@/agents/events';
import { asked, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { shows, tap } from '@/agents/testing/knowledge-actions';
import { fire, nav, resetNav, type, watchAlerts } from '@/agents/testing/roster-words';
import { withSquads } from '@/agents/testing/squads';
import AgentsSquadsRoute from '@/app/agents/squads';

jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@/layout/bottomInset', () => ({ useWindowInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-router', () => jest.requireActual<typeof import('@/agents/testing/roster-words')>('@/agents/testing/roster-words').expoRouter);
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/components/Sheet', () => jest.requireActual<typeof import('@/agents/testing/knowledge-actions')>('@/agents/testing/knowledge-actions').sheet);
jest.mock('@/components/ConnectionBanner', () => ({ ConnectionBanner: () => null }));
jest.mock('@/store/prefs', () => ({ loadPrefs: () => ({}), savePrefs: () => {} }));
let mockProjects = [{ id: 'p1', name: 'Fernwood', status: 'active' }];
jest.mock('@/projects/queries', () => ({ useProjectTree: () => ({ data: { projects: mockProjects } }) }));
const mockCopied: string[] = [];
jest.mock('expo-clipboard', () => ({ setStringAsync: async (text: string) => void mockCopied.push(text) }));
const mockShared: unknown[][] = [];
jest.mock('@/files/json-file', () => ({ shareJson: async (...args: unknown[]) => void mockShared.push(args), pickJson: async () => null }));

beforeEach(() => {
  newDesktop();
  resetNav();
  mockProjects = [{ id: 'p1', name: 'Fernwood', status: 'active' }];
  mockCopied.length = 0;
  mockShared.length = 0;
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

const page = () => show(<AgentsSquadsRoute />);

describe('the squads', () => {
  it('are listed with whose they are, and open on their members and on what is wrong', async () => {
    withSquads();
    const screen = await page();
    expect(nav.titles).toContain('Agents & Squads');
    await tap(screen, 'Bug squad, Axiboard, Finds and fixes');
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['@bug-squad · 2 members · 2 sessions at most', 'Finds why', 'What Tester does']));
    await tap(screen, 'My squad, Yours, Does my things');
    expect(shows(screen, 'An agent has its name.')).toBe(true);
    expect(shows(screen, 'Finds why')).toBe(true);
    await tap(screen, 'My squad, Yours, Does my things');
    expect(shows(screen, 'An agent has its name.')).toBe(false);
    await type(screen, 'Search squads', 'nothing');
    expect(shows(screen, 'No squad matches your search.')).toBe(true);
  });

  it('start in the project, or in the one picked; one that cannot be named does not start', async () => {
    withSquads();
    const screen = await page();
    await tap(screen, 'New squad: Bug squad');
    expect(nav.push).toHaveBeenLastCalledWith({ pathname: '/new-squad', params: { projectId: 'p1', squad: 'bug-squad' } });
    await expect(tap(screen, 'New squad: My squad')).rejects.toThrow('Cannot press');
    await unmountAll();
    mockProjects = [...mockProjects, { id: 'p2', name: 'Alder', status: 'active' }];
    const other = await page();
    await tap(other, 'New squad: Bug squad');
    await tap(other, 'Alder');
    expect(nav.push).toHaveBeenLastCalledWith({ pathname: '/new-squad', params: { projectId: 'p2', squad: 'bug-squad' } });
    await tap(other, 'New squad: Bug squad');
    await tap(other, 'Close sheet');
  });

  it('are made, changed, duplicated, copied, restored and deleted, with a question before what is lost', async () => {
    withSquads();
    const alerts = watchAlerts();
    const screen = await page();
    await tap(screen, 'Create squad…');
    expect(nav.push).toHaveBeenLastCalledWith({ pathname: '/agents/squad', params: {} });
    const choose = async (name: string, label: string) => {
      await tap(screen, `More for ${name}`);
      await tap(screen, label);
    };
    await choose('Docs squad', 'Edit…');
    expect(nav.push).toHaveBeenLastCalledWith({ pathname: '/agents/squad', params: { id: 'docs-squad' } });
    await choose('Docs squad', 'Duplicate');
    expect(asked('duplicate-agent-squad')).toEqual([['docs-squad']]);
    await choose('Docs squad', 'Copy JSON');
    expect(asked('get-agents-file')).toEqual([['squads', 'docs-squad']]);
    expect(mockCopied).toEqual(['{"squads":[]}']);
    await choose('Docs squad', 'Restore…');
    expect(asked('restore-agent-squad')).toEqual([]);
    await alerts.press('Restore');
    expect(asked('restore-agent-squad')).toEqual([['docs-squad']]);
    await choose('My squad', 'Delete…');
    expect(alerts.last()).toEqual(['Delete My squad?', 'It cannot be brought back. Its agents stay.']);
    await alerts.press('Delete');
    expect(asked('delete-agent-squad')).toEqual([['mine']]);
    await tap(screen, 'More for Bug squad');
    expect(shows(screen, 'Restore…')).toBe(false);
    await tap(screen, 'Close sheet');
    await tap(screen, 'Bug squad, Axiboard, Finds and fixes');
    await tap(screen, 'Edit…');
    expect(nav.push).toHaveBeenLastCalledWith({ pathname: '/agents/squad', params: { id: 'bug-squad' } });
  });

  it('say why they cannot be read or copied, and that an older computer has none', async () => {
    withSquads({ 'get-agents-file': () => ({ error: 'Gone' }) });
    const alerts = watchAlerts();
    const screen = await page();
    await tap(screen, 'More for My squad');
    await tap(screen, 'Copy JSON');
    expect(alerts.last()).toEqual(['Not copied', 'Gone']);
    await unmountAll();
    withSquads({ 'get-agent-squads': () => ({ error: 'No disk' }) });
    expect(textsOf(await page())).toContain('No disk');
    await unmountAll();
    newDesktop();
    expect(textsOf(await page())).toEqual(['Update Axiboard on the computer to change agents and squads from here.']);
  });

  it('are read again when they change, with the presets of New squad', () => {
    expect(agentStaleKeys('agent-squads-changed')).toEqual([['agent', 'get-agent-squads'], ['squad-presets'], ['session-agents']]);
  });
});

describe('the agents', () => {
  it('are all listed, found by words and by area, and open on their page', async () => {
    withSquads();
    const screen = await page();
    await tap(screen, 'Agents');
    expect(shows(screen, 'The switch says whether sessions can call an agent. 4 shown.')).toBe(true);
    await tap(screen, 'Draft writer, Yours, Writes drafts');
    await tap(screen, 'Analyst, What Analyst does');
    expect(nav.push.mock.calls.map(([to]) => to)).toEqual([
      { pathname: '/agents/[id]', params: { id: 'o1' } },
      { pathname: '/agents/[id]', params: { id: 'catalog:analyst' } },
    ]);
    await tap(screen, 'Which agents: All agents');
    await tap(screen, 'Changed by you');
    expect(shows(screen, 'The switch says whether sessions can call an agent. 1 shown.')).toBe(true);
    await type(screen, 'Search agents', 'nothing');
    expect(shows(screen, 'No agent matches your search.')).toBe(true);
  });

  it('are closed to sessions or opened, one of the catalog once it is the user’s', async () => {
    withSquads();
    const screen = await page();
    await tap(screen, 'Agents');
    await fire(screen, 'Sessions can call it: My tester', 'onValueChange', true);
    await fire(screen, 'Sessions can call it: Analyst', 'onValueChange', false);
    expect(asked('adopt-catalog-agent')).toEqual([['analyst']]);
    expect(asked('update-agent-profile')).toEqual([
      ['t1', { callable: true }],
      ['p9', { callable: false }],
    ]);
  });

  it('are changed on their page, and go back to the catalog’s after a yes', async () => {
    withSquads();
    const alerts = watchAlerts();
    const screen = await page();
    await tap(screen, 'Agents');
    await tap(screen, 'More for Analyst');
    expect(shows(screen, 'Restore…')).toBe(false);
    await tap(screen, 'Instructions…');
    expect(nav.push).toHaveBeenLastCalledWith({ pathname: '/agents/[id]', params: { id: 'p9', tab: 'instructions' } });
    await tap(screen, 'More for Draft writer');
    await tap(screen, 'Name and description…');
    expect(nav.push).toHaveBeenLastCalledWith({ pathname: '/agents/[id]', params: { id: 'o1', tab: 'settings' } });
    await tap(screen, 'More for My tester');
    await tap(screen, 'Restore…');
    await alerts.press('Restore');
    expect(asked('restore-default-agent')).toEqual([['t1']]);
  });

  it('say why they cannot be read', async () => {
    withSquads({ 'get-agent-profiles': () => ({ error: 'No agents' }) });
    const screen = await page();
    await tap(screen, 'Agents');
    expect(shows(screen, 'No agents')).toBe(true);
  });
});

describe('the files', () => {
  it('are exported to the device, one for the squads and one for the agents', async () => {
    withSquads();
    const screen = await page();
    await tap(screen, 'Files');
    await tap(screen, 'Export squads…');
    await tap(screen, 'Export agents…');
    expect(asked('get-agents-file')).toEqual([
      ['squads', null],
      ['agents', null],
    ]);
    expect(mockShared).toEqual([
      ['axiboard-squads.json', '{"squads":[]}', 'Export squads'],
      ['axiboard-agents.json', '{"squads":[]}', 'Export agents'],
    ]);
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['Exported 3 squads.', 'Exported 3 agents.']));
    await tap(screen, 'Import…');
    expect(nav.push).toHaveBeenLastCalledWith('/agents/import-json');
  });

  it('say why an export failed', async () => {
    withSquads({ 'get-agents-file': () => ({ error: 'No room' }) });
    const screen = await page();
    await tap(screen, 'Files');
    await tap(screen, 'Export squads…');
    expect(shows(screen, 'No room')).toBe(true);
  });

  it('leave the defaults to go back to, after a yes, only when something changed', async () => {
    withSquads();
    const alerts = watchAlerts();
    const screen = await page();
    await tap(screen, 'Files');
    await tap(screen, 'Restore default squads');
    await alerts.press('Restore');
    expect(asked('restore-default-squads')).toEqual([[]]);
    await tap(screen, 'Restore default agents');
    await alerts.press('Restore');
    expect(asked('restore-default-agents')).toEqual([[]]);
    await unmountAll();
    withSquads({ 'get-changed-agents': () => [], 'get-agent-squads': () => ({ squads: [], changedDefaults: 0, leadCli: 'claude' }) });
    const other = await page();
    await tap(other, 'Files');
    await settle();
    expect(shows(other, 'Restore default agents')).toBe(false);
    expect(shows(other, 'The squads of Axiboard are as it brings them.')).toBe(true);
  });
});
