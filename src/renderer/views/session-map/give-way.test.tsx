// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session map leaves its place to a page that the user opens from the sidebar, a menu or a key.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

type Show = (sessionId: string, ...rest: unknown[]) => unknown;
const host = vi.hoisted((): { show: unknown; active: string | null } => ({ show: null, active: 'here' }));
vi.mock('../../terminal/terminal-manager', () => ({
  wrapShowSession: (wrap: (current: Show) => Show) => {
    host.show = wrap(shownBelow);
  },
}));
vi.mock('../../app/shell/state', () => ({
  app: {
    get activeSessionId() {
      return host.active;
    },
  },
}));

import { noteScreen, screenOpens } from '../../app/nav/note-screen';
import { installGiveWay } from './give-way';
import { mapPlace, setMapPlace } from './map-place';

const shownBelow = vi.fn<Show>();
const showSession: Show = (...args) => (host.show as Show)(...args);
const isOpen = (): boolean => mapPlace.get().isOpen;
const press = (selector: string, type = 'pointerdown'): void => {
  document.querySelector(selector)?.dispatchEvent(new Event(type, { bubbles: true }));
};

beforeEach(() => {
  vi.useFakeTimers();
  // Later than every click of the tests before.
  vi.setSystemTime(Date.now() + 60_000);
  document.body.innerHTML = '<div id="sidebar"></div><div class="smap"><p class="card"></p></div>';
  shownBelow.mockClear();
  installGiveWay();
  setMapPlace({ isOpen: true, isBeside: false });
});
afterEach(() => {
  setMapPlace({ isOpen: false, isBeside: false });
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe('the map gives way', () => {
  test.each([
    ['a click in the sidebar', 'pointerdown', screenOpens],
    ['a key', 'keydown', noteScreen],
  ])('to a page that opens after %s', (_what, type, opens) => {
    press('#sidebar', type);
    opens();
    expect(isOpen()).toBe(false);
  });

  test('to another session, asked for from outside the page too, and to the one on show when it is clicked', () => {
    showSession('here', 'more');
    expect([isOpen(), shownBelow.mock.calls]).toEqual([true, [['here', 'more']]]);
    showSession('other');
    expect([isOpen(), shownBelow.mock.calls.length]).toEqual([false, 2]);
    setMapPlace({ isOpen: true });
    press('#sidebar');
    showSession('here');
    expect(isOpen()).toBe(false);
  });
});

describe('the map stays', () => {
  test('when the app draws the page again by itself', () => {
    screenOpens();
    press('#sidebar');
    vi.advanceTimersByTime(3000);
    screenOpens();
    expect(isOpen()).toBe(true);
  });

  test('after a click on its own cards', () => {
    press('.card');
    screenOpens();
    expect(isOpen()).toBe(true);
  });

  test('with a page beside it, where what is opened shows', () => {
    setMapPlace({ isBeside: true });
    press('#sidebar');
    screenOpens();
    showSession('other');
    expect(mapPlace.get()).toMatchObject({ isOpen: true, isBeside: true });
  });
});
