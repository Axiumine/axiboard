// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Close pane" (close-pane.ts): which split it takes the session out of, and when it does nothing.
import { beforeEach, expect, test, vi } from 'vitest';

const h = vi.hoisted(() => ({
  overview: false,
  docked: false,
  onScreen: true,
  inLayout: true,
  undock: vi.fn(),
  remove: vi.fn(),
  area: document.createElement('div'),
}));
vi.mock('../../views/overview/dock', () => ({ isOverviewDocked: () => h.docked, undockFromOverview: h.undock }));
vi.mock('../../views/overview/overview', () => ({ isSessionOverviewOpen: () => h.overview }));
vi.mock('../../views/tiles/tile-view', () => ({
  removeFromSplit: h.remove,
  tileCurrentId: (id: string) => id,
  tileState: { scope: 'main' },
  tileStore: () => ({ layoutOf: () => (h.inLayout ? {} : null) }),
  tileViewOnScreen: () => h.onScreen,
}));
vi.mock('../shell/state', () => ({ el: () => h.area }));

import { canClosePane, closePane } from './close-pane';

beforeEach(() => {
  Object.assign(h, { overview: false, docked: false, onScreen: true, inLayout: true });
  h.area.className = '';
  h.undock.mockClear();
  h.remove.mockClear();
});

test('on the Session tab the session leaves the split on screen', () => {
  closePane('s1');
  expect(h.remove).toHaveBeenCalledWith('s1');
  expect(h.undock).not.toHaveBeenCalled();
});

test('a split that is not on screen stays: off screen, behind the Chat, or a session shown alone', () => {
  for (const change of [{ onScreen: false }, { inLayout: false }]) {
    Object.assign(h, { onScreen: true, inLayout: true }, change);
    expect(canClosePane('s1')).toBe(false);
    closePane('s1');
  }
  Object.assign(h, { onScreen: true, inLayout: true });
  h.area.className = 'sessions-chat';
  closePane('s1');
  expect(h.remove).not.toHaveBeenCalled();
});

test('on the Session Overview only a docked pane closes', () => {
  h.overview = true;
  closePane('s1');
  expect(h.undock).not.toHaveBeenCalled();
  h.docked = true;
  closePane('s1');
  expect(h.undock).toHaveBeenCalledWith('s1');
  expect(h.remove).not.toHaveBeenCalled();
});
