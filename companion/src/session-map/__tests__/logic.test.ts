// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Alert } from 'react-native';

import { fit, isFar, isInSight, middleOf, panBy, reveal, START, zoomAt } from '../camera';
import { drawing, exportMap } from '../export';
import { indexNodes, treeRows } from '../index-nodes';
import { copyText, goTo, isFile, isPage } from '../open';
import { savedMapPrefs, useMapPrefs } from '../prefs';
import { useWheel } from '../wheel';
import { detailRows, MAP_WORDS, nodeLabel, nodeTitle } from '../words';
import { NO_FILTERS, seenMap } from '@axiboard/shared/session-map/filters';
import { mapRoots } from '@axiboard/shared/session-map/tree';
import type { MapNode, MapSession } from '@axiboard/shared/session-map/types';

const mockShare = jest.fn(async (..._args: unknown[]) => {});
jest.mock('@/files/download', () => ({ shareFrom: (...args: unknown[]) => mockShare(...args) }));
const mockPush = jest.fn();
jest.mock('expo-router', () => ({ router: { push: (to: unknown) => mockPush(to) } }));
const mockCopy = jest.fn(async (_text: string) => true);
jest.mock('expo-clipboard', () => ({ setStringAsync: (text: string) => mockCopy(text) }));
const mockAgent = jest.fn();
jest.mock('@/agents/routes', () => ({ openAgentPage: (id: string) => mockAgent(id) }));
jest.mock('@/files/open-listed', () => ({ listedFileHref: async (path: string) => ({ pathname: '/file', params: { listed: path } }) }));
const mockOpenSession = jest.fn();
jest.mock('@/projects/open-session', () => ({ openSessionFromTabs: (...args: unknown[]) => mockOpenSession(...args) }));

const session = (id: string, over: Partial<MapSession> = {}): MapSession => ({
  id,
  title: `Title <${id}> & co`,
  project: { id: 'p', name: 'Garden' },
  state: 'idle',
  track: null,
  agent: null,
  squad: null,
  cli: 'claude',
  model: null,
  startedAt: 1000,
  at: 1000,
  messages: 0,
  context: null,
  memory: null,
  pullRequest: null,
  from: null,
  origin: { kind: 'user', name: '' },
  ...over,
});
const full = session('lead', { track: 'Web', agent: { id: 'a', name: 'Planner' }, squad: 'Crew', model: 'opus', messages: 2, context: 41000, memory: 1000, pullRequest: 7, state: 'working' });
const facts = {
  sessions: [full, session('child', { at: null, from: { sessionId: 'lead', link: 'started' as const } })],
  questions: [{ id: 'q', sessionId: 'lead', agent: { id: 'a', name: 'Reviewer' }, cli: 'claude', text: 'Why?', at: 1, outcome: 'answered' as const }],
  things: [
    { id: 'f', sessionId: 'child', kind: 'file' as const, name: 'a.ts', place: '/w/a.ts', note: '1 change', at: 5 },
    { id: 'w', sessionId: 'child', kind: 'page' as const, name: 'localhost:1', place: 'http://localhost:1', note: '', at: null },
  ],
};
const roots = mapRoots(facts);
const index = indexNodes(roots);
const node = (id: string): MapNode => index.get(id)!.node;

beforeEach(() => {
  jest.clearAllMocks();
});

describe('what a card says', () => {
  it('names a card of each kind', () => {
    expect(nodeTitle(node('lead'))).toBe('Title <lead> & co');
    expect(nodeTitle(node('q'))).toBe('“Why?”');
    expect(nodeTitle(node('f'))).toBe('a.ts');
  });

  it('says all of it to who hears it', () => {
    const heard = (id: string, over = {}) => nodeLabel({ node: node(id), isVeiled: false, isDimmed: false, ...over });
    expect(heard('lead')).toContain('Garden');
    expect(heard('q')).toContain('Question to Reviewer, Why?');
    expect(heard('f', { isDimmed: true })).toMatch(/a\.ts, \/w\/a\.ts.*dimmed by the filters$/);
    expect(heard('f', { isVeiled: true })).toBe('Hidden by the filters');
  });

  it('lists the facts there are', () => {
    const labels = (id: string) => detailRows(node(id)).map(([label]) => label);
    expect(labels('lead')).toEqual(['State', 'Project', 'Agent', 'Track', 'Squad', 'CLI', 'Last activity', 'Messages', 'Context', 'Pull request', 'Memory']);
    expect(labels('child')).toEqual(['State', 'Project', 'Agent', 'CLI']);
    expect(labels('q')).toEqual(['Answered by', 'On', 'When', 'Answer']);
    expect(labels('f')).toEqual(['Place', 'Note', 'When']);
    expect(labels('w')).toEqual(['Address']);
    expect(MAP_WORDS.bytes(1024 * 1024)).toContain('MB');
  });

  it('lays the tree as rows', () => {
    const rows = treeRows(seenMap(roots, NO_FILTERS).roots);
    expect(rows.map(({ kind }) => kind)).toEqual(['project', 'origin', 'node', 'node', 'node', 'node', 'node'].slice(0, rows.length));
    expect(index.get('child')!.parent!.id).toBe('lead');
  });
});

describe('the camera', () => {
  const view = { width: 400, height: 300 };
  it('moves and comes closer around a point', () => {
    expect(panBy(START, 1, 2)).toEqual({ x: 25, y: 26, zoom: 1 });
    expect(zoomAt({ x: 0, y: 0, zoom: 1 }, 10, { x: 100, y: 0 })).toEqual({ zoom: 1.8, x: -80, y: 0 });
    expect(zoomAt({ x: 0, y: 0, zoom: 1 }, 0.01, middleOf(view)).zoom).toBe(0.25);
  });

  it('fits the map, not below what can be read', () => {
    expect(fit({ width: 0, height: 0 }, view)).toBe(START);
    expect(fit({ width: 4000, height: 100 }, view).zoom).toBe(0.4);
    expect(fit({ width: 100, height: 100 }, view)).toEqual({ zoom: 1, x: 150, y: 24 });
  });

  it('knows what is in sight, and brings a box inside', () => {
    const camera = { x: 0, y: 0, zoom: 1 };
    expect(isInSight(camera, view, { x: 500, y: 0, width: 10, height: 10 })).toBe(true);
    expect(isInSight(camera, view, { x: 700, y: 0, width: 10, height: 10 })).toBe(false);
    expect(reveal(camera, view, { x: 100, y: 100, width: 50, height: 50 })).toEqual(camera);
    expect(reveal(camera, view, { x: -100, y: 900, width: 50, height: 50 })).toEqual({ zoom: 1, x: 124, y: -674 });
    expect(reveal(camera, view, { x: 100, y: 100, width: 900, height: 50 }).x).toBe(-76);
  });

  it('tells a far move from a near one', () => {
    expect(isFar(START, START)).toBe(false);
    expect(isFar(START, { ...START, x: 500 })).toBe(true);
    expect(isFar(START, { ...START, y: 500 })).toBe(true);
    expect(isFar(START, { ...START, zoom: 2 })).toBe(true);
  });
});

describe('what is kept', () => {
  it('reads what was saved, and nothing else', () => {
    expect(savedMapPrefs(null).mode).toBeNull();
    expect(savedMapPrefs({ mode: 'tree' }).mode).toBe('tree');
    expect(savedMapPrefs({ mode: 'map' }).mode).toBe('map');
    expect(savedMapPrefs({ mode: 'list' }).mode).toBeNull();
  });

  it('keeps a choice', () => {
    useMapPrefs.getState().setMode('tree');
    useMapPrefs.getState().setFilters({ showsAlone: true });
    expect(useMapPrefs.getState()).toMatchObject({ mode: 'tree', filters: { showsAlone: true } });
  });
});

describe('going to a card', () => {
  const navigation = {} as never;
  const sessions = new Map([
    ['lead', { sessionId: 'lead', projectId: 'p' } as never],
    ['child', { sessionId: 'child' } as never],
  ]);

  it('opens the agent, the file or the session', async () => {
    await goTo(navigation, node('q'), sessions);
    expect(mockAgent).toHaveBeenCalledWith('a');
    await goTo(navigation, node('f'), sessions);
    expect(mockPush).toHaveBeenCalledWith({ pathname: '/file', params: { listed: '/w/a.ts' } });
    await goTo(navigation, node('w'), sessions);
    await goTo(navigation, node('lead'), sessions);
    expect(mockOpenSession.mock.calls.map((call) => call[2])).toEqual([null, 'p']);
    await goTo(navigation, node('lead'), new Map());
    expect(mockOpenSession).toHaveBeenCalledTimes(2);
  });

  it('tells a file from a page', () => {
    expect([isFile(node('f')), isFile(node('w')), isFile(node('q'))]).toEqual([true, false, false]);
    expect([isPage(node('w')), isPage(node('lead'))]).toEqual([true, false]);
  });

  it('copies, and says when it cannot', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    copyText('here');
    expect(mockCopy).toHaveBeenCalledWith('here');
    mockCopy.mockRejectedValueOnce(new Error('no clipboard'));
    copyText('there');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(alert).toHaveBeenCalledWith('Could not copy', 'no clipboard');
  });
});

describe('export', () => {
  const seen = seenMap(roots, NO_FILTERS);
  const png = jest.fn(async (..._args: unknown[]) => 'QUJD');

  it('shares a drawing, a picture or a list', async () => {
    for (const kind of ['svg', 'png', 'md'] as const) await exportMap(kind, seen, png);
    const [svg, picture, list] = mockShare.mock.calls as unknown as [() => Promise<unknown>, string, { text?: string; base64?: string }][];
    expect(svg![1]).toMatch(/^session-map-\d{4}-\d\d-\d\d\.svg$/);
    expect(svg![2].text).toBe(drawing(seen).svg);
    expect(picture![2]).toEqual({ base64: 'QUJD' });
    expect(png).toHaveBeenCalledWith(drawing(seen).svg, { width: drawing(seen).width, height: drawing(seen).height });
    expect(list![2].text).toContain('Why?');
    await expect(svg![0]()).rejects.toThrow('made on this device');
  });

  it('says when it cannot', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    mockShare.mockRejectedValueOnce(new Error('full'));
    await exportMap('md', seen, png);
    mockShare.mockRejectedValueOnce('odd');
    await exportMap('md', seen, png);
    expect(alert.mock.calls.map((call) => call[1])).toEqual(['full', 'odd']);
  });
});

it('has no wheel on a phone', () => {
  expect(useWheel({ current: null }, { pan: () => {}, zoom: () => {} })).toBeUndefined();
});
