// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { PLAIN_SEARCH, textSearchOf } from '@axiboard/shared/list-search';
import { pressLabel, pressText, textsOf } from '@/activity/testing/press';
import { desktop, newDesktop, show, unmountAll } from '@/agents/testing/desktop';
import { FilterChips, ListControls } from '@/components/sessions/ListControls';
import { OverviewPage } from '@/components/sessions/OverviewPage';
import { SessionList } from '@/components/sessions/SessionList';
import { patchViewPrefs, viewPrefsFrom, type ViewPatch, type ViewPrefs } from '@/sessions/list-prefs';
import type { Session } from '@/sessions/model';
import { agentChoices, choicesOn, filterChips, resetFilters } from '@/sessions/view';

// Filtering and grouping the sessions by their agent, over the real saved choices.

let mockModel: any;
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('expo-router', () => ({ router: {} }));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@/sessions/useSessionListModel', () => ({ useSessionListModel: () => mockModel }));
jest.mock('@/session-extras/list', () => ({ useKnowsPullRequests: () => false }));
jest.mock('../../Sheet', () => ({
  Sheet: ({ visible, children, onClose }: { visible: boolean; children?: React.ReactNode; onClose: () => void }) => {
    const react = jest.requireActual<typeof import('react')>('react');
    return visible ? react.createElement(react.Fragment, null, react.createElement('close', { accessibilityLabel: 'close', onPress: onClose }), children) : null;
  },
}));
jest.mock('@/components/SearchStopBar', () => ({ SearchStopBar: () => null }));
jest.mock('@/components/PullRefresh', () => ({ usePullRefresh: () => undefined }));
jest.mock('@/components/SessionActions', () => ({ SessionActions: () => null }));
jest.mock('@/components/SessionRow', () => ({ SessionRow: () => null }));
jest.mock('@/components/TerminalView', () => ({ TerminalView: () => null }));
jest.mock('@/processes/session-memory', () => ({ useSessionMemory: () => new Map() }));
jest.mock('@/projects/list-ui', () => ({ useListUi: () => null }));
jest.mock('@/sessions/previews', () => ({ useSessionPreviews: () => new Map(), previewText: () => null }));
jest.mock('../Groups', () => ({ GroupHeader: () => null, GroupMenu: () => null }));
jest.mock('../OverviewCard', () => ({ OverviewCard: () => null }));
jest.mock('../OverviewHeader', () => ({ OverviewHeader: () => null }));

const session = (sessionId: string, over: Partial<Session> = {}): Session => ({ sessionId, projectPath: '/demo/shop', ...over });
const sessions = [session('1', { agentId: 'b', agentName: 'Reviewer' }), session('2', { agentId: 'a', agentName: 'Night triage' }), session('3'), session('4', { agentId: 'c' })];
const changes: ViewPatch[] = [];

function model(filters: ViewPatch['filters'] = {}, by: ViewPrefs['group']['by'] = 'none') {
  const applied = patchViewPrefs(viewPrefsFrom(undefined), { filters, group: { by } }, 'all');
  return {
    applied,
    prefs: applied,
    update: (patch: ViewPatch) => changes.push(patch),
    online: true,
    sessions,
    inProject: false,
    underField: false,
    choosesGroups: true,
    data: { ready: true, loading: false, facts: { projects: [], live: {}, notices: {}, launches: new Map() }, clis: null, sessions },
    search: { searching: false, query: '', excluded: new Set(), windows: false, search: '', options: textSearchOf(PLAIN_SEARCH), setOptions: () => {}, error: null },
    changeQuery: () => {},
    list: { total: 0, running: 0, runningSessions: [], groups: [] },
    resort: () => {},
    open: () => {},
    resume: async () => {},
    setExpanded: () => {},
  };
}

const radios = (renderer: Awaited<ReturnType<typeof show>>) => textsOf(renderer);
const openView = async () => {
  const renderer = await show(<ListControls model={mockModel} />);
  await pressText(renderer, 'Filter & view');
  return renderer;
};

beforeEach(() => {
  newDesktop();
  changes.length = 0;
  mockModel = model();
});
afterEach(unmountAll);

describe('the agents to filter by', () => {
  it('are those of the sessions, by name, with the chosen one kept when no session is of it', () => {
    expect(agentChoices(sessions, undefined)).toEqual([
      { id: 'c', name: 'Agent' },
      { id: 'a', name: 'Night triage' },
      { id: 'b', name: 'Reviewer' },
    ]);
    expect(agentChoices([], 'gone')).toEqual([{ id: 'gone', name: 'Agent' }]);
    expect(agentChoices(sessions, 'a')).toHaveLength(3);
  });

  it('have a chip with their name, which takes the filter off, and count as a choice', () => {
    const view = model({ agent: 'b' }).applied;
    expect(filterChips(view.filters, [], agentChoices(sessions, 'b'))).toEqual([{ key: 'agent', label: 'Reviewer', clear: { agent: undefined } }]);
    expect(filterChips(view.filters, [])[0].label).toBe('Agent');
    expect(choicesOn(view, false)).toBe(1);
  });

  it('is taken off by Reset filters, which the shared defaults would leave on', () => {
    const set = patchViewPrefs(viewPrefsFrom(undefined), { filters: { agent: 'a', period: '7d' } }, 'all');
    expect(set.filters.agent).toBe('a');
    const reset = patchViewPrefs(set, { filters: resetFilters() }, 'all');
    expect(reset.filters.agent).toBeUndefined();
    expect(reset.filters.period).toBe('any');
  });
});

describe('"Filter & view" with agents', () => {
  it('offers each agent and Any, and grouping by agent', async () => {
    const renderer = await openView();
    expect(radios(renderer)).toEqual(expect.arrayContaining(['Any', 'Night triage', 'Reviewer']));
    await pressText(renderer, 'Night triage');
    expect(changes.at(-1)).toEqual({ filters: { agent: 'a' } });
    await pressText(renderer, 'Any');
    expect(changes.at(-1)).toEqual({ filters: { agent: undefined } });
    expect(textsOf(renderer).filter((text) => text === 'Agent').length).toBeGreaterThanOrEqual(2);
  });

  it('closes, and keeps the choices', async () => {
    const renderer = await openView();
    await pressLabel(renderer, 'close');
    expect(textsOf(renderer)).not.toContain('Night triage');
    expect(changes).toEqual([]);
  });

  it('shows nothing of them on a computer without agents', async () => {
    desktop.methods.clear();
    const renderer = await openView();
    expect(textsOf(renderer)).not.toContain('Night triage');
    expect(textsOf(renderer)).not.toContain('Agent');
  });

  it('takes the filter off from its chip, and from Reset filters', async () => {
    mockModel = model({ agent: 'b' });
    const chips = await show(<FilterChips model={mockModel} />);
    await pressLabel(chips, 'Remove the filter Reviewer');
    expect(changes).toEqual([{ filters: { agent: undefined } }]);
    const renderer = await openView();
    await pressText(renderer, 'Reset filters');
    expect(changes.at(-1)).toHaveProperty('filters.agent', undefined);
    expect(Object.keys(changes.at(-1)!.filters!)).toContain('agent');
  });
});

describe.each([
  ['the Sessions list', () => <SessionList />],
  ['the Session Overview', () => <OverviewPage />],
])('an empty %s filtered by agent', (_name, page) => {
  it('resets the agent too', async () => {
    mockModel = model({ agent: 'b' });
    const renderer = await show(page());
    const empty = renderer.container.queryAll((node) => node.type === 'Text' && node.children.join('') === 'Reset filters');
    expect(empty).not.toHaveLength(0);
    await act(async () => {
      await pressText(renderer, 'Reset filters');
    });
    expect(Object.keys(changes.at(-1)!.filters!)).toContain('agent');
    expect(changes.at(-1)!.filters!.agent).toBeUndefined();
  });
});
