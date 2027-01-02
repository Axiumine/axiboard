// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the session map is drawn from and where it is: the place kept, the words, the facts of the lists, the view.
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const { schedules, pullRequests, contexts } = vi.hoisted(() => ({ schedules: new Map<string, { name: string }>(), pullRequests: new Map<string, { number: number }[]>(), contexts: new Map<string, number>() }));
vi.mock('../projects/helpers-island', () => ({ projectHelpers: () => scenarios.helpers, onSessionForgotten: () => undefined }));
vi.mock('../schedules/schedules-model', () => ({ scheduleById: (id: string) => schedules.get(id) ?? null }));
vi.mock('../../state/session-pull-requests', async (actual) => ({ ...(await actual<object>()), pullRequestsOf: (id: string) => pullRequests.get(id) ?? [] }));
vi.mock('../../state/session-context', async (actual) => ({ ...(await actual<object>()), contextTokensOf: (id: string) => contexts.get(id) ?? null }));

import { must } from '../../../../testing/page-doubles/cov12-dom';
import { partly } from '../../../../testing/stand-in';
import { NO_FILTERS, seenMap } from '../../../../shared/src/session-map/filters';
import { layoutMap } from '../../../../shared/src/session-map/layout';
import { mapRoots } from '../../../../shared/src/session-map/tree';
import type { SessionMapAnswer } from '../../../../shared/src/session-map/types';
import { app, sessionMap } from '../../app/shell/state';
import type { AppSession } from '../../app/shell/state';
import { mapFacts, readMapAnswer } from './map-facts';
import { broughtIn, fitted, inSight, zoomed } from './map-view';
import { MAP_WORDS, mapPalette } from './map-words';
import * as scenarios from './session-map.scenarios';
import { READ_EVERY_MS, useSessionMap } from './use-session-map';

const { FACTS, LISTED, api, say, startAgain } = scenarios;
const ANSWER: SessionMapAnswer = { questions: [], things: [], from: {}, models: { lead: 'claude-opus-5-6' }, titles: {} };

beforeEach(() => {
  startAgain();
  sessionMap().clear();
  for (const one of LISTED) sessionMap().set(one.sessionId, one);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  sessionMap().clear();
});

describe('where the map is', () => {
  /** The module as a window that opens now has it. */
  const again = async (): Promise<typeof import('./map-place')> => {
    vi.resetModules();
    return import('./map-place');
  };

  test('how it is shown, its filters and its edge are kept for the next time; that it is open, and what is searched, are not', async () => {
    const first = await again();
    first.openSessionMap();
    first.setMapPlace({ mode: 'tree', share: 60, chosen: 'lead', filters: { ...NO_FILTERS, chosen: { ...NO_FILTERS.chosen, project: ['shop'] }, hides: ['project'], query: 'cart' } });
    const { mapPlace } = await again();
    expect(mapPlace.get()).toMatchObject({ isOpen: false, mode: 'tree', share: 60, chosen: null, filters: { hides: ['project'], query: '' } });
    expect(mapPlace.get().filters.chosen.project).toEqual(['shop']);
  });

  test.each([
    ['nothing', null],
    ['something that is no JSON', '{'],
    ['something of another shape', '{"mode":"list","share":"wide","filters":7}'],
  ])('with %s kept it is a map with no filters', async (_name, kept) => {
    if (kept) localStorage.setItem('sessionMap.v1', kept);
    const { mapPlace } = await again();
    expect(mapPlace.get()).toMatchObject({ mode: 'map', share: 46, filters: NO_FILTERS });
  });

  test('the edge stays between its limits, and a storage that refuses stops nothing', async () => {
    localStorage.setItem('sessionMap.v1', '{"share":99}');
    const { asShare, mapPlace, setMapPlace, closeSessionMap } = await again();
    expect([mapPlace.get().share, asShare(3), asShare(50)]).toEqual([70, 25, 50]);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    setMapPlace({ isOpen: true, isBeside: true, page: 'http://localhost:4780', chosen: 'lead' });
    expect(mapPlace.get().isOpen).toBe(true);
    closeSessionMap();
    expect(mapPlace.get()).toMatchObject({ isOpen: false, isBeside: false, page: null, chosen: null });
  });
});

describe('the words and the colours', () => {
  test('a CLI has its name, a terminal its own', () => {
    expect([MAP_WORDS.cli('terminal'), MAP_WORDS.cli('codex')]).toEqual(['Terminal', 'Codex']);
    expect(MAP_WORDS.ago(Date.now())).toBe('just now');
  });

  test('a picture gets each colour of the theme as it is painted, with a canvas to read it or without', () => {
    const map = document.createElement('div');
    document.body.append(map);
    const style = vi.spyOn(window, 'getComputedStyle').mockImplementation((element) => partly<CSSStyleDeclaration>({ color: element instanceof HTMLElement ? element.style.color : '' }));
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    expect(mapPalette(map)).toMatchObject({ ground: 'var(--smap-ground)', states: { working: 'var(--smap-working)' } });
    let filled = '';
    const pen = {
      get fillStyle() {
        return `#${filled}`;
      },
      set fillStyle(value: string) {
        filled = value.replace(/\W/g, '');
      },
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(partly<CanvasRenderingContext2D>(pen));
    expect(mapPalette(map).asked).toBe('#varsmapasked');
    expect(map.children).toHaveLength(0);
    style.mockRestore();
    map.remove();
  });
});

describe('the facts', () => {
  test('come from the lists of the window: its titles, states, projects, tracks, memory, context and pull requests', () => {
    sessionMap().set('old', partly<AppSession>({ sessionId: 'old', archived: 1 }));
    sessionMap().set('timed', partly<AppSession>({ sessionId: 'timed', scheduleId: 'night' }));
    schedules.set('night', { name: 'Nightly check' });
    pullRequests.set('lead', [{ number: 12 }]);
    contexts.set('lead', 91_000);
    app.sessionMemoryById = new Map([['lead', 420_000_000]]);
    const { sessions } = mapFacts(ANSWER);
    const byId = new Map(sessions.map((one) => [one.id, one]));
    expect(byId.has('old')).toBe(false);
    expect(byId.get('lead')).toMatchObject({ title: 'Title of lead', state: 'working', project: { id: 'shop' }, track: 'Checkout', memory: 420_000_000, context: 91_000, pullRequest: 12, model: 'claude-opus-5-6' });
    expect(byId.get('helper')).toMatchObject({ state: 'stopped', track: null, memory: null, context: null, pullRequest: null });
    expect(byId.get('alone')).toMatchObject({ project: { id: null }, track: null });
    expect(byId.get('timed')?.origin).toEqual({ kind: 'schedule', name: 'Nightly check' });
    schedules.clear();
    expect(mapFacts(null).sessions.find(({ id }) => id === 'timed')?.origin.kind).toBe('schedule');
    app.sessionMemoryById = new Map();
  });

  test('what the lists do not say is asked of the main process, with the sessions that others came from and that are in no list', async () => {
    api.getSessionMap.mockResolvedValue(ANSWER);
    expect(await readMapAnswer(null)).toBe(ANSWER);
    expect(api.getSessionMap).toHaveBeenLastCalledWith(
      LISTED.map(({ sessionId }) => sessionId),
      [],
    );
    await readMapAnswer({ ...ANSWER, from: { lost: { sessionId: 'nowhere', link: 'continued' } } });
    expect(api.getSessionMap.mock.lastCall?.[1]).toEqual(['nowhere']);
  });
});

describe('the trees while the map is in sight', () => {
  const idsOf = (read: ReturnType<typeof useSessionMap>): string[] => read.roots.map(({ node }) => node.id);

  test('they are read again every so often, when the projects or the handoffs change, and not in a window that is hidden', async () => {
    vi.useFakeTimers();
    const { result, unmount } = renderHook(() => useSessionMap());
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(api.getSessionMap).toHaveBeenCalledTimes(1);
    expect(idsOf(result.current).sort((a, b) => a.localeCompare(b))).toEqual(['alone', 'deep', 'helper', 'lead', 'lost']);
    await act(() => vi.advanceTimersByTimeAsync(READ_EVERY_MS));
    expect(api.getSessionMap).toHaveBeenCalledTimes(2);
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    await act(() => vi.advanceTimersByTimeAsync(READ_EVERY_MS));
    expect(api.getSessionMap).toHaveBeenCalledTimes(2);
    hidden.mockRestore();
    await act(async () => {
      say.projectsChanged();
      say.handoffsChanged();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(api.getSessionMap).toHaveBeenCalledTimes(4);
    unmount();
    await vi.advanceTimersByTimeAsync(READ_EVERY_MS);
    expect(api.getSessionMap).toHaveBeenCalledTimes(4);
  });

  test('a read that fails is said, and the map stays with what it has', async () => {
    api.getSessionMap.mockRejectedValueOnce(new Error('gone'));
    const { result } = renderHook(() => useSessionMap());
    await act(async () => {});
    expect([result.current.isFailed, result.current.roots.length]).toEqual([true, 5]);
    await act(async () => {
      say.projectsChanged();
      await Promise.resolve();
    });
    expect(result.current.isFailed).toBe(false);
  });

  test('the trees stay in the order the map opened with, and a new one comes first', async () => {
    sessionMap().clear();
    const at = (sessionId: string, lastActivity: string): AppSession => partly<AppSession>({ sessionId, modified: lastActivity });
    sessionMap().set('a', at('a', '2026-12-31T10:00:00Z'));
    sessionMap().set('b', at('b', '2026-12-31T09:00:00Z'));
    const { result } = renderHook(() => useSessionMap());
    await act(async () => {});
    const opened = idsOf(result.current);
    sessionMap().set('b', at('b', '2026-12-31T11:00:00Z'));
    sessionMap().set('c', at('c', '2026-12-31T08:00:00Z'));
    await act(async () => {
      api.getSessionMap.mockResolvedValue({ ...ANSWER });
      say.projectsChanged();
      await Promise.resolve();
    });
    expect(idsOf(result.current)).toEqual(['c', ...opened]);
  });
});

describe('the view', () => {
  const roots = mapRoots(FACTS);
  const all = layoutMap(seenMap(roots, { ...NO_FILTERS, showsAlone: true }).roots);
  const size = { width: 1000, height: 700 };
  const cardOf = (id: string) => must(all.cards.find(({ seen }) => seen.node.id === id));

  test('all of the map is fitted in the window, never so small that it cannot be read', () => {
    const view = fitted(all, { width: 4000, height: 4000 });
    expect(view.zoom).toBe(1);
    expect(view.x).toBe((4000 - all.width) / 2);
    expect(view.y).toBe(24);
    expect(fitted(all, { width: 300, height: 200 })).toMatchObject({ zoom: 0.82, x: 24 });
  });

  test('with filters what they leave lit is fitted', () => {
    const seen = seenMap(roots, { ...NO_FILTERS, showsAlone: true, query: 'Title of alone' });
    const layout = layoutMap(seen.roots);
    const lit = must(layout.cards.find(({ seen: one }) => one.node.id === 'alone'));
    const view = fitted(layout, size);
    expect(view.y + lit.y * view.zoom).toBeGreaterThan(0);
    expect(view.y + (lit.y + lit.height) * view.zoom).toBeLessThan(size.height);
  });

  test('the point under the pointer stays where it is as the map is enlarged, between two limits', () => {
    const at = { x: 300, y: 200 };
    const view = zoomed({ x: 100, y: 50, zoom: 1 }, 1.5, at);
    expect(view).toEqual({ zoom: 1.5, x: 0, y: -25 });
    expect([zoomed(view, 100, at).zoom, zoomed(view, 0.001, at).zoom]).toEqual([1.8, 0.25]);
  });

  test('a card out of sight is brought in by as little as it takes', () => {
    const card = cardOf('deep');
    expect(broughtIn({ x: -5000, y: -5000, zoom: 1 }, card, size)).toEqual({ zoom: 1, x: 24 - card.x, y: 24 - card.y });
    const far = broughtIn({ x: 5000, y: 5000, zoom: 1 }, card, size);
    expect(far.y + card.y + card.height).toBe(size.height - 24);
    expect(broughtIn(far, card, size)).toEqual(far);
    expect(broughtIn({ x: 5000, y: 5000, zoom: 1 }, card, { width: 100, height: 60 })).toEqual({ zoom: 1, x: 24 - card.x, y: 24 - card.y });
  });

  test('only what is in the window, and a little around it, is drawn', () => {
    expect(inSight(all, { x: 0, y: 0, zoom: 1 }, { width: 9000, height: 9000 })).toEqual({ cards: all.cards, lines: all.lines });
    expect(inSight(all, { x: 90_000, y: 0, zoom: 1 }, size)).toEqual({ cards: [], lines: [] });
  });
});
