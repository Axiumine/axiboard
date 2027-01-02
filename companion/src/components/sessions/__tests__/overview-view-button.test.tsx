// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { show, unmountAll } from '@/agents/testing/desktop';
import { press, shows, tap } from '@/agents/testing/knowledge-actions';
import { NO_CHOICE, useOverviewView } from '@/sessions/overview-view';
import { OverviewViewButton } from '../OverviewViewButton';

// The View menu of the Session Overview: columns or the size of a card, sections or carousels, and back to how it was.

let mockSaved: Record<string, unknown> = {};
jest.mock('@/store/prefs', () => ({ loadPrefs: () => mockSaved, savePrefs: (patch: object) => Object.assign(mockSaved, patch) }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/components/Sheet', () => jest.requireActual<typeof import('@/agents/testing/knowledge-actions')>('@/agents/testing/knowledge-actions').sheet);
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));

const view = () => mockSaved.overviewView;

beforeEach(() => {
  mockSaved = {};
  useOverviewView.setState({ view: null });
});
afterEach(unmountAll);

async function menu() {
  const screen = await show(<OverviewViewButton />);
  await tap(screen, 'View');
  return screen;
}

describe('the View menu', () => {
  it('takes the columns or the width of a card, whichever was said last', async () => {
    const screen = await menu();
    await tap(screen, '4');
    expect(view()).toEqual({ ...NO_CHOICE, columns: 4 });
    await tap(screen, 'More card width');
    await tap(screen, 'More card width');
    expect([view(), shows(screen, '460')]).toEqual([{ ...NO_CHOICE, cardWidth: 460 }, true]);
    await tap(screen, 'Less card height');
    expect(view()).toEqual({ ...NO_CHOICE, cardWidth: 460, cardHeight: 280 });
  });

  it('goes no further than the sizes the computer has', async () => {
    mockSaved = { overviewView: { cardWidth: 320, cardHeight: 1200 } };
    const screen = await menu();
    expect([await press(screen, 'Less card width'), await press(screen, 'More card height')]).toEqual([false, false]);
    expect(await press(screen, 'Less card height')).toBe(true);
  });

  it('has the way the carousels go and their cards only for carousels, which Reset view leaves as they are', async () => {
    const screen = await menu();
    expect(shows(screen, 'Carousels go')).toBe(false);
    for (const choice of ['Carousels', 'Down', 'Fit', 'More card height']) await tap(screen, choice);
    expect(view()).toEqual({ ...NO_CHOICE, carousels: true, axis: 'down', fit: true, cardHeight: 360 });
    await tap(screen, 'Reset view');
    expect(view()).toEqual({ ...NO_CHOICE, carousels: true, axis: 'down', fit: true });
    for (const choice of ['Across', 'Scroll', 'Sections']) await tap(screen, choice);
    expect(view()).toEqual(NO_CHOICE);
    await tap(screen, 'Close sheet');
    expect(shows(screen, 'Reset view')).toBe(false);
  });
});
