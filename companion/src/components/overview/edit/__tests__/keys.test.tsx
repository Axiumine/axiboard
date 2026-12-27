// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import '@/overview/testing/native';
import { act } from 'react';
import { ScrollView } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import type { EditKeys } from '@/overview/edit/computer';
import { askEdit, dropEdit } from '@/overview/edit/open-edits';
import { fakeAppState } from '@/overview/testing/app-state';
import { computer } from '@/overview/testing/fake-connection';
import { keepsLayouts, shown } from '@/overview/testing/layouts';
import { newOverview, NOW, type OverviewScreen } from '@/overview/testing/overview';
import { hearBack } from '@/overview/testing/page';
import { queryClient } from '@/remote/query';
import type { Placed } from '@axiboard/shared/overview/types';

// The keys of a computer while an Overview is composed, in the grid and in the list, and the widget of the last step, which
// comes in sight. Which key does what is in overview/edit/__tests__/computer-web.test.tsx.

let mockKeys: EditKeys;
let mockIsOn: boolean;
let mockIsUnderDialog: boolean;

jest.mock('@/overview/edit/computer', () => ({
  ...jest.requireActual<typeof import('@/overview/edit/computer')>('@/overview/edit/computer'),
  useEditKeys: (isOn: boolean, keys: EditKeys) => {
    mockIsOn = isOn;
    mockKeys = keys;
  },
  isUnderDialog: () => mockIsUnderDialog,
}));

const LAYOUT: readonly Placed[] = [
  { id: 'plan', x: 0, y: 0, w: 4, h: 6 },
  { id: 'phases', x: 4, y: 0, w: 4, h: 6 },
  { id: 'todos', x: 0, y: 6, w: 6, h: 8 },
];

let day = 0;
let page: OverviewScreen;
let back: ReturnType<typeof hearBack>;
const scrollTo = jest.mocked(ScrollView.prototype.scrollTo);

const key = async (press: (keys: EditKeys) => void) => {
  await act(async () => press(mockKeys));
  await page.pass(100);
};
/** The widgets as they are composed now. */
const items = () => mockKeys.items;
const placeOf = (id: string) => {
  const { x, y, w, h } = items().find((item) => item.id === id) ?? {};
  return [x, y, w, h];
};
const order = () => items().map(({ id }) => id);

/** The widgets get their place in the page, under the first row of the editor; in the list each is 60 high. */
const layOut = () =>
  act(async () => {
    for (const { props } of page.all(({ type, props: { onLayout } }) => type === 'View' && typeof onLayout === 'function')) {
      props.onLayout({ persist: () => {}, nativeEvent: { layout: { x: 0, y: 40, width: 360, height: items().length * 60 } } });
    }
  });

const compose = async (width: number, height: number) => {
  page = newOverview({ width });
  await page.draw();
  await act(async () => {
    askEdit('p');
  });
  await page.tap('Continue');
  await page.isHigh(height);
  await layOut();
  scrollTo.mockClear();
};

beforeEach(() => {
  day += 1;
  mockIsUnderDialog = false;
  jest.useFakeTimers({ now: NOW + day * 86_400_000 });
  fakeAppState();
  computer.reset();
  keepsLayouts(shown(LAYOUT));
  back = hearBack();
});

afterEach(async () => {
  await page.clear();
  dropEdit('p');
  await jest.advanceTimersByTimeAsync(20_000);
  queryClient.clear();
  computer.changes();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('the keys in the grid', () => {
  beforeEach(() => compose(1200, 800));

  it('move a widget, and with Shift resize it, a cell at a time', async () => {
    await key((keys) => keys.onArrow('phases', 'right', false));
    expect(placeOf('phases')).toEqual([5, 0, 4, 6]);
    await key((keys) => keys.onArrow('phases', 'left', false));
    expect(placeOf('phases')).toEqual([4, 0, 4, 6]);
    await key((keys) => keys.onArrow('phases', 'right', true));
    await key((keys) => keys.onArrow('phases', 'down', true));
    expect(placeOf('phases')).toEqual([4, 0, 5, 7]);
    await key((keys) => keys.onArrow('phases', 'left', true));
    await key((keys) => keys.onArrow('phases', 'up', true));
    expect(placeOf('phases')).toEqual([4, 0, 4, 6]);
    await key((keys) => keys.onArrow('plan', 'down', false));
    expect(placeOf('plan')[1]).toBeGreaterThan(0);
  });

  it('remove a widget, undo, do again, and open the size of one', async () => {
    const before = items();
    await key((keys) => keys.onRemove('plan'));
    expect(order()).not.toContain('plan');
    await key((keys) => keys.onUndo());
    expect(items()).toEqual(before);
    await key((keys) => keys.onRedo());
    expect(order()).not.toContain('plan');
    await key((keys) => keys.onPick('todos'));
    expect(page.has('One row more')).toBe(true);
  });

  it('do nothing on a widget that is gone, nor with the editor out of view', async () => {
    await key((keys) => keys.onRemove('plan'));
    const before = items();
    for (const isShift of [true, false]) await key((keys) => keys.onArrow('plan', 'right', isShift));
    expect(items()).toEqual(before);
    expect(mockIsOn).toBe(true);
    await page.draw({ active: false });
    expect(mockIsOn).toBe(false);
  });

  it('leave the editor with Escape, but not from a dialog over it, which closes alone', async () => {
    mockIsUnderDialog = true;
    await act(async () => {
      expect(back.press()).toBe(true);
    });
    await page.pass(100);
    expect(page.has('Add widgets')).toBe(true);
    mockIsUnderDialog = false;
    await act(async () => {
      back.press();
    });
    await page.pass(100);
    expect(page.has('Add widgets')).toBe(false);
  });

  it('bring what they moved out of sight back in sight, and leave the page still for what is there', async () => {
    await key((keys) => keys.onArrow('plan', 'right', true));
    expect(scrollTo).not.toHaveBeenCalled();
    await page.isHigh(200);
    scrollTo.mockClear();
    await key((keys) => keys.onArrow('todos', 'right', true));
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect((scrollTo.mock.calls[0]?.[0] as { y: number }).y).toBeGreaterThan(0);
  });
});

describe('the keys in the list', () => {
  beforeEach(() => compose(360, 120));

  it('move a widget up and down in it, and never past its ends', async () => {
    const first = order();
    expect(first).toEqual(['plan', 'phases', 'todos']);
    for (const to of ['left', 'right', 'up'] as const) await key((keys) => keys.onArrow('plan', to, false));
    expect(order()).toEqual(first);
    await key((keys) => keys.onArrow('phases', 'up', false));
    expect(order()).toEqual(['phases', 'plan', 'todos']);
    await key((keys) => keys.onArrow('phases', 'down', false));
    expect(order().indexOf('phases')).toBe(1);
  });

  it('scroll to a widget that was just added at the end', async () => {
    await page.tap('Add widgets');
    const [add] = page.labels().filter((label) => label.startsWith('Add ') && label !== 'Add widgets');
    await page.tap(add ?? '');
    await layOut();
    await page.pass(100);
    expect(items()).toHaveLength(4);
    expect(scrollTo).toHaveBeenCalled();
  });
});
