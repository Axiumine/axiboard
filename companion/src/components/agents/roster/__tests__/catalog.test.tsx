// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The two lists of the agents, Catalog and Used, and the page of an agent of the catalog: what each shows, what starting
// or customizing a ready agent asks the computer, and the single list kept for an older desktop.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import * as Linking from 'expo-linking';

import { pressLabel, pressText, textsOf } from '@/activity/testing/press';
import { agentStaleKeys } from '@/agents/events';
import { asked, desktop, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { computer, later, nav, profile, propsOf, resetNav, row, type, watchAlerts } from '@/agents/testing/roster-words';
import { squad } from '@/agents/testing/squads';
import AgentScreen from '@/app/agents/[id]';
import AgentsScreen from '@/app/agents/index';
import { queryClient } from '@/remote/query';
import { AGENT_LIST_WORDS } from '@axiboard/shared/agents-roster-list';
import { act } from 'react';
import { StyleSheet } from 'react-native';

jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@/layout/bottomInset', () => ({ useWindowInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-router', () => jest.requireActual<typeof import('@/agents/testing/roster-words')>('@/agents/testing/roster-words').expoRouter);
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/components/ConnectionBanner', () => ({ ConnectionBanner: () => null }));
jest.mock('@/components/page/PageHeader', () => ({ PageHeader: () => null, PageButton: () => null }));
jest.mock('@/components/agents/roster/AgentPage', () => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return { AgentPage: ({ id }: { id: string }) => <Text>{`page of ${id}`}</Text> };
});
const mockSaved = new Map<string, string>();
jest.mock('expo-secure-store', () => ({ getItemAsync: async (key: string) => mockSaved.get(key) ?? null, setItemAsync: async (key: string, value: string) => void mockSaved.set(key, value) }));
jest.mock('@/store/prefs', () => ({ loadPrefs: () => ({}), savePrefs: () => {} }));
jest.mock('@/projects/queries', () => ({ useProjectTree: () => ({ data: { projects: [] } }) }));

const ready = (id: string, name: string, area: string, role: string) => ({ id, name, area, role, icon: 'list', color: 'green', skills: [] });
const catalog = () => ({
  areas: [
    { id: 'engineering', name: 'Engineering' },
    { id: 'finance', name: 'Finance' },
  ],
  agents: [ready('backend', 'Backend Architect', 'engineering', 'Designs services'), ready('analyst', 'Financial Analyst', 'finance', 'Reads the numbers')],
});
const worker = () => row({ id: 'u1', name: 'Release keeper', firstUsedAt: '2026-12-10T00:00:00Z' });
const mine = () => row({ id: 'o1', name: 'Draft writer', role: 'Writes drafts' });
const analyst = () => ({
  ...ready('analyst', 'Financial Analyst', 'finance', 'Reads the numbers'),
  instructions: 'Check every figure twice.',
  source: 'https://example.com/analyst.md',
  license: 'MIT',
  skillDetails: [{ name: 'spreadsheets', description: 'Works with tables', source: '', license: 'MIT', files: [{ path: 'notes.md', size: 40 }] }],
});

const withCatalog = (over: Record<string, (params: any[]) => unknown> = {}) =>
  computer({
    'create-agent-profile': () => ({ id: 'new' }),
    'get-agent-profiles': () => [worker(), mine()],
    'get-agent-catalog': catalog,
    'get-catalog-agent': analyst,
    'get-catalog-skill': () => ({ body: 'Open the sheet first.' }),
    'get-catalog-skill-file': () => ({ text: 'Columns are dates.' }),
    'adopt-catalog-agent': () => profile({ id: 'p9', name: 'Financial Analyst', catalogId: 'analyst', origin: 'catalog' }),
    'get-agents': () => ({ agents: [] }),
    ...over,
  });

/** The labels of the two lists, with their counts. */
const lists = (texts: string[]) => texts.filter((text) => /^(Catalog|Used) \d+$/.test(text));

beforeEach(() => {
  newDesktop();
  resetNav();
  mockSaved.clear();
});
afterEach(async () => {
  await unmountAll();
  jest.restoreAllMocks();
});

// The list picked is remembered by the app for as long as it runs: the tests of what opens before a pick come first.
describe('the two lists of the agents', () => {
  it('opens on Catalog while no agent has worked, and goes to Used when the list read again says one did', async () => {
    let rows = [mine()];
    withCatalog({ 'get-agent-profiles': () => rows });
    const screen = await show(<AgentsScreen />);
    expect(lists(textsOf(screen))).toEqual(['Catalog 3', 'Used 0']);
    expect(textsOf(screen)).toContain('Draft writer');
    rows = [worker(), mine()];
    await act(async () => {
      for (const queryKey of agentStaleKeys('agent-profiles-changed')) void queryClient.invalidateQueries({ queryKey: [...queryKey] });
    });
    await settle();
    expect(lists(textsOf(screen))).toEqual(['Catalog 3', 'Used 1']);
    expect(textsOf(screen)).toContain('Release keeper');
    expect(textsOf(screen)).not.toContain('Draft writer');
  });

  it('keeps the areas closed until opened, and the user’s own open', async () => {
    withCatalog();
    const screen = await show(<AgentsScreen />);
    await pressText(screen, 'Catalog 3');
    expect(mockSaved.get('agentsList')).toBe('catalog');
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['Yours, not used yet 1', 'Draft writer', 'Engineering 1', 'Finance 1']));
    expect(textsOf(screen)).not.toContain('Financial Analyst');
    await pressText(screen, 'Finance 1');
    expect(textsOf(screen)).toContain('Financial Analyst');
    await pressText(screen, 'Finance 1');
    expect(textsOf(screen)).not.toContain('Financial Analyst');
    await pressText(screen, 'Yours, not used yet 1');
    expect(textsOf(screen)).not.toContain('Draft writer');
  });

  it('searches both lists, opening the areas that have a match', async () => {
    withCatalog();
    const screen = await show(<AgentsScreen />);
    await type(screen, 'Search agents', 'numbers');
    expect(lists(textsOf(screen))).toEqual(['Catalog 1', 'Used 0']);
    expect(textsOf(screen)).toContain('Financial Analyst');
    await pressText(screen, 'Used 0');
    expect(textsOf(screen)).toContain('No agent of this list matches your search.');
    expect(textsOf(screen)).not.toContain('Browse the catalog');
  });

  it('says why Used is empty, and leads to the catalog', async () => {
    withCatalog({ 'get-agent-profiles': () => [] });
    const screen = await show(<AgentsScreen />);
    await pressText(screen, 'Used 0');
    expect(textsOf(screen).some((text) => text.startsWith('No agent has worked yet.'))).toBe(true);
    await pressText(screen, 'Browse the catalog');
    expect(textsOf(screen)).toContain('Engineering 1');
  });

  it('says when every ready agent has worked, and when the catalog could not be read', async () => {
    const used = (id: string) => row({ id, catalogId: id, firstUsedAt: '2026-12-10T00:00:00Z' });
    withCatalog({ 'get-agent-profiles': () => [used('backend'), used('analyst')] });
    const screen = await show(<AgentsScreen />);
    await pressText(screen, 'Catalog 0');
    expect(textsOf(screen)).toContain('Every ready agent has worked: they are all in Used.');
    await unmountAll();
    withCatalog({ 'get-agent-profiles': () => [], 'get-agent-catalog': () => ({ error: 'No catalog here.' }) });
    const other = await show(<AgentsScreen />);
    expect(lists(textsOf(other))).toEqual(['Catalog 0', 'Used 0']);
    expect(textsOf(other)).toContain(AGENT_LIST_WORDS.none);
  });

  it('turns while the catalog is read', async () => {
    withCatalog({ 'get-agent-catalog': () => new Promise(() => {}) });
    const screen = await show(<AgentsScreen />);
    expect(screen.container.queryAll((node) => node.type === 'ActivityIndicator')).toHaveLength(1);
    expect(textsOf(screen)).not.toContain('Release keeper');
  });

  it('opens the page of a ready agent, and starts a session with the profile made of it', async () => {
    let made = false;
    withCatalog({
      'adopt-catalog-agent': () => {
        made = true;
        return profile({ id: 'p9' });
      },
      'get-agents': () => ({ agents: made ? [{ id: 'p9' }] : [] }),
    });
    const screen = await show(<AgentsScreen />);
    await pressText(screen, 'Catalog 3');
    await pressText(screen, 'Finance 1');
    await pressText(screen, 'Financial Analyst');
    expect(nav.push).toHaveBeenLastCalledWith({ pathname: '/agents/[id]', params: { id: 'catalog:analyst' } });
    const style = propsOf(screen, 'Financial Analyst, Reads the numbers', 'style')!.style;
    expect(StyleSheet.flatten(style({ pressed: true })).backgroundColor).toBeDefined();
    expect(StyleSheet.flatten(style({ pressed: false })).backgroundColor).toBeUndefined();
    await pressLabel(screen, 'New session with Financial Analyst');
    await settle();
    expect(asked('adopt-catalog-agent')).toEqual([['analyst']]);
    expect(nav.push).toHaveBeenLastCalledWith({ pathname: '/new', params: { agent: 'p9' } });
  });

  it('has a third list with a computer that has squads: how many, what each is for, and what they are when there is none', async () => {
    let squads = [squad(), squad({ id: 'docs-squad', name: 'Docs squad', purpose: 'Writes' })];
    let refused = '';
    withCatalog({ 'get-agent-squads': () => (refused ? { error: refused } : { squads, changedDefaults: 0, leadCli: 'claude' }) });
    const screen = await show(<AgentsScreen />);
    await pressText(screen, 'Squads 2');
    expect(mockSaved.get('agentsList')).toBe('squads');
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['Finds and fixes', 'Writes']));
    expect(textsOf(screen)).not.toContain('Engineering 1');
    await type(screen, 'Search agents', 'writes');
    expect(textsOf(screen)).toContain('Squads 1');
    await type(screen, 'Search agents', 'nothing');
    expect(textsOf(screen)).toContain('No squad matches your search.');
    await type(screen, 'Search agents', '');
    squads = [];
    await unmountAll();
    withCatalog({ 'get-agent-squads': () => ({ squads, changedDefaults: 0, leadCli: 'claude' }) });
    expect(textsOf(await show(<AgentsScreen />)).some((text) => text.startsWith('A squad is a group of agents'))).toBe(true);
    await unmountAll();
    refused = 'No disk';
    withCatalog({ 'get-agent-squads': () => ({ error: refused }) });
    expect(textsOf(await show(<AgentsScreen />))).toContain('The squads could not be read. No disk');
    await unmountAll();
    // An older computer has none, whatever list was picked with another.
    withCatalog();
    expect(lists(textsOf(await show(<AgentsScreen />)))).toEqual(['Catalog 3', 'Used 1']);
  });
});

describe('a desktop from before the catalog', () => {
  const single = (texts: string[]) => {
    expect(lists(texts)).toEqual([]);
    expect(texts).toEqual(expect.arrayContaining(['Your agents', 'Release keeper', 'Draft writer']));
  };

  it('has the one list when it has no catalog, and is not asked for one', async () => {
    computer({ 'create-agent-profile': () => ({}), 'get-agent-profiles': () => [worker(), mine()] });
    const screen = await show(<AgentsScreen />);
    single(textsOf(screen));
    expect(asked('get-agent-catalog')).toEqual([]);
  });

  it('has the one list when its agents do not say when they first worked', async () => {
    const old = () => [worker(), mine()].map(({ firstUsedAt: _left, ...rest }) => rest);
    withCatalog({ 'get-agent-profiles': old });
    const screen = await show(<AgentsScreen />);
    single(textsOf(screen));
  });
});

describe('the page of an agent of the catalog', () => {
  const open = async (over: Record<string, (params: any[]) => unknown> = {}) => {
    withCatalog(over);
    nav.params = { id: 'catalog:analyst' };
    const screen = await show(<AgentScreen />);
    return screen;
  };

  it('says what it is for, its skills, instructions and origin', async () => {
    const opened = jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('No browser'));
    const screen = await open();
    expect(nav.titles).toContain('Financial Analyst');
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['Reads the numbers', 'Ready to use · Finance', 'spreadsheets', 'Works with tables', 'Written for Axiboard', 'Check every figure twice.', 'example.com/analyst.md · MIT']));
    await pressText(screen, 'example.com/analyst.md · MIT');
    expect(opened).toHaveBeenCalledWith('https://example.com/analyst.md');
  });

  it('asks for the text of a skill and of its files only when they are opened', async () => {
    const screen = await open();
    expect(asked('get-catalog-skill')).toEqual([]);
    await pressText(screen, 'SKILL.md');
    await settle();
    expect(textsOf(screen)).toContain('Open the sheet first.');
    await pressText(screen, '1 more file');
    expect(asked('get-catalog-skill-file')).toEqual([]);
    await pressText(screen, 'notes.md · 40 characters');
    await settle();
    expect(textsOf(screen)).toContain('Columns are dates.');
    expect(asked('get-catalog-skill-file')).toEqual([['spreadsheets', 'notes.md']]);
    await pressText(screen, 'SKILL.md');
    expect(textsOf(screen)).not.toContain('Open the sheet first.');
  });

  it('says of a text that it is on its way, or why it could not be read', async () => {
    const screen = await open({ 'get-catalog-skill': () => new Promise(() => {}), 'get-catalog-skill-file': () => ({ error: 'That file is gone.' }) });
    await pressText(screen, 'SKILL.md');
    expect(textsOf(screen)).toContain('Reading…');
    await pressText(screen, '1 more file');
    await pressText(screen, 'notes.md · 40 characters');
    await settle();
    expect(textsOf(screen)).toContain('That file is gone.');
  });

  it('offers no files for a skill that is its SKILL.md alone', async () => {
    const lone = { name: 'checklists', description: 'Keeps a list', source: '', license: 'MIT', files: [] };
    const screen = await open({ 'get-catalog-agent': () => ({ ...analyst(), skillDetails: [lone] }) });
    expect(textsOf(screen)).toContain('SKILL.md');
    expect(textsOf(screen).some((text) => /more files?$/.test(text))).toBe(false);
  });

  it('says when it comes with no skill', async () => {
    const screen = await open({ 'get-catalog-agent': () => ({ ...analyst(), skillDetails: [] }), 'get-agent-catalog': () => ({ areas: [], agents: [] }) });
    expect(textsOf(screen)).toContain('It comes with no skill: none was found that would help it.');
    expect(textsOf(screen)).toContain('Ready to use · finance');
  });

  it('customizes by making it the user’s, then shows its instructions in place of this page', async () => {
    const screen = await open();
    await pressText(screen, 'Customize');
    await settle();
    expect(asked('adopt-catalog-agent')).toEqual([['analyst']]);
    expect(nav.replace).toHaveBeenLastCalledWith({ pathname: '/agents/[id]', params: { id: 'p9', tab: 'instructions' } });
  });

  it('asks it with the profile made of it, where the computer can be asked', async () => {
    const screen = await open({ 'prepare-agent-ask': () => ({}) });
    await pressText(screen, 'Ask');
    await settle();
    expect(asked('adopt-catalog-agent')).toEqual([['analyst']]);
    expect(nav.push).toHaveBeenLastCalledWith({ pathname: '/agents/ask', params: { profileId: 'p9' } });
    await unmountAll();
    expect(textsOf(await open())).not.toContain('Ask');
  });

  it('adopts once on two taps, and goes nowhere if the user has left meanwhile', async () => {
    const held = later();
    const screen = await open({ 'adopt-catalog-agent': () => held.promise });
    const press = propsOf(screen, 'Customize')!.onPress;
    await act(async () => {
      press();
      press();
    });
    await settle();
    expect(asked('adopt-catalog-agent')).toHaveLength(1);
    expect(propsOf(screen, 'New session')!.disabled).toBe(true);
    nav.focused = false;
    await act(async () => held.give(profile({ id: 'p9' })));
    await settle();
    expect(nav.replace).not.toHaveBeenCalled();
    expect(nav.push).not.toHaveBeenCalled();
  });

  it('says why it could not be made, and starts nothing', async () => {
    const alerts = watchAlerts();
    const screen = await open({ 'adopt-catalog-agent': () => ({ error: 'You have too many agents.' }) });
    await pressText(screen, 'New session');
    await settle();
    expect(alerts.last()).toEqual(['That did not work', 'You have too many agents.']);
    expect(nav.push).not.toHaveBeenCalled();
  });

  it('opens the page of one made before that cannot start', async () => {
    const screen = await open({ 'adopt-catalog-agent': () => profile({ id: 'p9', status: 'archived' }) });
    await pressText(screen, 'New session');
    await settle();
    expect(nav.push).toHaveBeenLastCalledWith({ pathname: '/agents/[id]', params: { id: 'p9' } });
  });

  it('is the page of the user’s agent once that has worked', async () => {
    const screen = await open({ 'get-agent-profiles': () => [row({ id: 'p9', catalogId: 'analyst', firstUsedAt: '2026-12-10T00:00:00Z' })] });
    expect(textsOf(screen)).toEqual(['page of p9']);
  });

  it('says why it could not be read, that it is being read, or that the computer is away', async () => {
    const gone = await open({ 'get-catalog-agent': () => ({ error: 'It is not in the catalog.' }) });
    expect(textsOf(gone)).toContain('It is not in the catalog.');
    await unmountAll();
    const reading = await open({ 'get-catalog-agent': () => new Promise(() => {}) });
    expect(reading.container.queryAll((node) => node.type === 'ActivityIndicator')).toHaveLength(1);
    await unmountAll();
    queryClient.clear();
    desktop.state.status = { state: 'offline' };
    const away = await open();
    expect(textsOf(away)).toContain('The computer is not connected.');
  });
});
