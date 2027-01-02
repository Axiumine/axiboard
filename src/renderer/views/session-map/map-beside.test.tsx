// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session map in the page: the room it takes, the edge with what is beside it, the page that a session serves.
import { act, cleanup, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('./SessionMap', () => ({ SessionMap: ({ isOwn }: { isOwn: boolean }) => <p>{isOwn ? 'own map' : 'map'}</p> }));
vi.mock('./give-way', () => ({ installGiveWay: () => void gaveWay() }));
vi.mock('./show-here', () => ({ showHere: (...args: unknown[]) => void shown(...args) }));
vi.mock('../project-page/project-window', () => ({ isMapOwnWindow: () => scenarios.pages.isMapOwnWindow(), showProjectHere: vi.fn() }));
vi.mock('../projects/helpers-island', () => ({ projectHelpers: () => scenarios.helpers }));
vi.mock('../stopped-session/stopped-session', () => ({ selectSession: vi.fn() }));
vi.mock('../agent-profiles/agents-page', () => ({ openAgentPage: vi.fn() }));
vi.mock('../session-changes/SessionChangesDialog', () => ({ showSessionChanges: vi.fn() }));
vi.mock('../project-files/files-reveal', () => ({ revealInProjectTree: vi.fn() }));
vi.mock('../web/WebPage', () => ({
  WebPage: ({ container, url, title, onClose }: { container: HTMLElement; url: string; title: string; onClose: () => void }) => (
    <button type="button" data-in={container.className} data-url={url} onClick={onClose}>
      {title}
    </button>
  ),
}));

import { must } from '../../../../testing/page-doubles/cov12-dom';
import { unmountIsland } from '../../app/mount';
import { installSessionMap } from './install';
import { mapPlace, setMapPlace } from './map-place';
import * as scenarios from './session-map.scenarios';

const shown = vi.fn();
const gaveWay = vi.fn();
const frame = (): HTMLElement => must(document.getElementById('frame'));
const host = (): HTMLElement => must(document.getElementById('session-map'));
/** With the turn after it: what is drawn then is there. */
const after = (change: () => void): Promise<void> =>
  act(async () => {
    change();
    await Promise.resolve();
  });
const installed = (): Promise<void> => after(installSessionMap);

beforeEach(() => {
  scenarios.startAgain();
  shown.mockClear();
  gaveWay.mockClear();
  document.body.innerHTML = '<button id="session-map-btn"></button><div id="frame"><div id="session-map"></div></div>';
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000);
});
afterEach(() => {
  const mounted = document.getElementById('session-map');
  if (mounted)
    act(() => {
      unmountIsland(mounted);
    });
  cleanup();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe('the map in the page', () => {
  test('opens from its button, in the main area, and leaves no trace when it closes', async () => {
    await installed();
    expect([host().textContent, frame().className]).toEqual(['', '']);
    act(() => must(document.getElementById('session-map-btn')).click());
    expect([host().textContent, frame().className]).toEqual(['map', 'with-map']);
    await after(() => setMapPlace({ isBeside: true }));
    expect(frame().className).toBe('with-map with-page-beside');
    const { style } = frame();
    expect(['--smap-beside', '--smap-map-part', '--smap-page-part'].map((name) => style.getPropertyValue(name))).toEqual(['46%', '54fr', '46fr']);
    await after(() => setMapPlace({ isOpen: false }));
    expect([host().textContent, frame().className]).toEqual(['', '']);
  });

  test('leaves its place to what the sidebar opens, and its button there closes it again', async () => {
    await installed();
    expect(gaveWay).toHaveBeenCalledOnce();
    const button = must(document.getElementById('session-map-btn'));
    act(() => button.click());
    expect(mapPlace.get().isOpen).toBe(true);
    act(() => button.click());
    expect([mapPlace.get().isOpen, host().textContent]).toEqual([false, '']);
  });

  test('is open at once in a window of its own, and a window is told what to show', async () => {
    scenarios.pages.isMapOwnWindow.mockReturnValue(true);
    await installed();
    expect(host().textContent).toBe('own map');
    expect(gaveWay).not.toHaveBeenCalled();
    scenarios.say.windowAction({ op: 'show-here', session: 'lead' });
    expect(shown).toHaveBeenCalledWith({ op: 'show-here', session: 'lead' }, []);
  });

  test('is in no page that has no place for it', async () => {
    document.body.innerHTML = '<p></p>';
    await installed();
    const loose = document.createElement('div');
    loose.id = 'session-map';
    vi.spyOn(document, 'getElementById').mockReturnValue(loose);
    await installed();
    expect(loose.childNodes).toHaveLength(0);
  });
});

describe('what is beside the map', () => {
  test('shares with it only the room that the sidebar leaves', async () => {
    vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockReturnValue(200);
    await installed();
    await after(() => setMapPlace({ isOpen: true, isBeside: true }));
    const edge = must(host().querySelector('.smap-edge'));
    fireEvent.mouseDown(edge, { clientX: 600 });
    fireEvent.mouseMove(document, { clientX: 520 });
    expect(mapPlace.get().share).toBeCloseTo(56);
    fireEvent.mouseUp(document);
  });

  test('is made wider by its edge, between its limits', async () => {
    await installed();
    await after(() => setMapPlace({ isOpen: true, isBeside: true }));
    const edge = must(host().querySelector('.smap-edge'));
    fireEvent.mouseDown(edge, { clientX: 540 });
    fireEvent.mouseMove(document, { clientX: 440 });
    expect(mapPlace.get().share).toBeCloseTo(56);
    fireEvent.mouseMove(document, { clientX: 0 });
    expect(mapPlace.get().share).toBe(70);
    fireEvent.mouseMove(document, { clientX: 990 });
    expect(mapPlace.get().share).toBe(25);
    fireEvent.mouseUp(document);
    expect(frame().style.getPropertyValue('--smap-beside')).toBe('25%');
  });

  test('is the page that a session serves, a new one for each address, and its button closes it', async () => {
    await installed();
    await after(() => setMapPlace({ isOpen: true, isBeside: true, page: 'http://localhost:4780/a' }));
    const page = (): HTMLElement => must(host().querySelector<HTMLElement>('[data-url]'));
    expect([page().textContent, page().dataset.in, frame().className]).toEqual(['localhost:4780', 'smap-page-slot', 'with-map with-page-beside with-served-page']);
    const first = page();
    await after(() => setMapPlace({ page: 'http://localhost:3000/' }));
    expect([page() === first, page().textContent]).toEqual([false, 'localhost:3000']);
    act(() => page().click());
    expect(mapPlace.get()).toMatchObject({ isOpen: true, isBeside: false, page: null });
  });
});
