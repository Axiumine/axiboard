// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import '@/overview/testing/native';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Platform, ScrollView, TextInput } from 'react-native';

import { queryClient } from '@/remote/query';
import { fakeAppState } from '../testing/app-state';
import { computer } from '../testing/fake-connection';
import { keepsLayouts, shown } from '../testing/layouts';
import { newOverview, type OverviewScreen } from '../testing/overview';

// It is as tall as the keyboard, which a test does not have.
jest.mock('@/components/composer/ScreenKeyboardSpacer', () => ({ ScreenKeyboardSpacer: () => null }));

/** A view that is there in the window. */
const at = (top: number, height: number) => ({ measureInWindow: (done: (...place: number[]) => void) => done(0, top, 360, height) });

let page: OverviewScreen;
let scrollTo: ReturnType<typeof jest.fn>;

/** The page is 700 high and begins at 100; it is scrolled by 1000. The keyboard then takes all but `left` of it. */
async function opensKeyboard(field: ReturnType<typeof at> | null, heights: number[]) {
  const left = heights.at(-1) ?? 700;
  scrollTo = jest.fn();
  const { prototype } = ScrollView as unknown as { prototype: Record<string, () => unknown> };
  for (const [name, does] of Object.entries({ scrollTo, getNativeScrollRef: () => at(100, left), getInnerViewRef: () => at(-900, 3000) })) prototype[name] = does as () => unknown;
  jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue(field as never);
  await page.isHigh(700);
  for (const height of heights) await page.isHigh(height);
  await page.screen.pass(200);
}

beforeEach(async () => {
  jest.useFakeTimers();
  fakeAppState();
  computer.reset();
  keepsLayouts(shown([{ id: 'quicktodo', x: 0, y: 0, w: 6, h: 4 }]));
  page = newOverview();
  await page.draw();
});

afterEach(async () => {
  await page.clear();
  queryClient.clear();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('the field in use, when the keyboard opens', () => {
  it('is brought back over it once it is open, where Android left it under it', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    await opensKeyboard(at(720, 48), [500, 300]);
    // Its bottom is 1668 down the page, and 12 of space are under it.
    expect(scrollTo.mock.calls).toEqual([[{ y: 1668 + 12 - 300, animated: true }]]);
  });

  it('is left where it is when it is in sight, when there is none, and where the system does it', async () => {
    const platform = jest.replaceProperty(Platform, 'OS', 'android');
    await opensKeyboard(at(300, 48), [300]);
    expect(scrollTo).not.toHaveBeenCalled();
    await opensKeyboard(null, [300]);
    expect(scrollTo).not.toHaveBeenCalled();
    platform.replaceValue('ios');
    await opensKeyboard(at(720, 48), [300]);
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
