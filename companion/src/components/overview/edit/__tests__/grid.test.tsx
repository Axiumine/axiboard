// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import '@/overview/testing/native';
import { act } from 'react';
import { StyleSheet, type ViewStyle } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { askEdit, dropEdit } from '@/overview/edit/open-edits';
import { GAP } from '@/overview/fit';
import { fakeAppState } from '@/overview/testing/app-state';
import { computer } from '@/overview/testing/fake-connection';
import { keepsLayouts, shown } from '@/overview/testing/layouts';
import { newOverview, NOW, ready, type OverviewScreen } from '@/overview/testing/overview';
import { hearAlerts, hearBack } from '@/overview/testing/page';
import { queryClient } from '@/remote/query';
import { COLUMNS, minOf } from '@axiboard/shared/overview/layout';
import type { Placed } from '@axiboard/shared/overview/types';

// The Overview while it is composed in the grid: on a tablet, an unfolded phone, a computer.

const WIDTH = 1200;
const COLUMN = (WIDTH + GAP) / COLUMNS;
const LAYOUT: readonly Placed[] = [
  { id: 'prs', x: 0, y: 0, w: 6, h: 4 },
  { id: 'from-the-future', x: 6, y: 0, w: 4, h: 4 },
  { id: 'todos', x: 0, y: 4, w: 4, h: 8 },
];

type Handlers = Record<'onStart' | 'onUpdate' | 'onEnd', (event: object, isDone?: boolean) => void>;
type Gesture = { kind: string; of: { kind: string; does: Handlers }[] };

let day = 0;
let page: OverviewScreen;
let kept: ReturnType<typeof keepsLayouts>;
let back: ReturnType<typeof hearBack>;

const saved = () => (computer.callsOf('save-overview-layout') as [string | null, { items: Placed[] }, number][]).at(-1)?.[1].items ?? [];
/** What each widget says of itself, in the order they are drawn. */
const slots = () => page.labels().filter((label) => label.includes(', column '));
const slotOf = (title: string) => slots().find((label) => label.startsWith(`${title}, `)) ?? title;
const acts = (title: string, actionName: string) => page.does(slotOf(title), 'onAccessibilityAction', { nativeEvent: { actionName } });
/** What a finger does on a widget, from its place in the list of the ones drawn. */
const gestureOf = (at: number) => {
  const race = page.all(({ type }) => type === 'GestureDetector')[at]?.props.gesture as Gesture | undefined;
  const does = (kind: string) => race?.of.find((one) => one.kind === kind)?.does as Handlers;
  return { pan: does('pan'), tap: does('tap') };
};
const finger = (translationX = 0, translationY = 0, at = { x: 20, y: 20 }) => ({ x: at.x + translationX, y: at.y + translationY, absoluteY: 300, translationX, translationY });
const styleOf = (title: string) => {
  const node = page.find(slotOf(title)).parent;
  return StyleSheet.flatten((node?.type === 'GestureDetector' ? node.parent : node)?.props.style as ViewStyle);
};

const done = async () => {
  await page.tap('Done');
  await page.pass(0);
};

beforeEach(async () => {
  day += 1;
  jest.useFakeTimers({ now: NOW + day * 86_400_000 });
  fakeAppState();
  computer.reset();
  kept = keepsLayouts(shown(LAYOUT));
  back = hearBack();
  page = newOverview({ width: WIDTH });
  await page.draw();
  await page.isHigh(800);
  await act(async () => {
    askEdit('p');
  });
  await page.tap('Continue');
  await page.isHigh(800);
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

describe('the widgets in the grid', () => {
  it('are drawn as they are, one it does not know too, and nothing in them acts', async () => {
    expect(slots()).toEqual(['Pull requests, column 1, row 1, 6 columns wide, 4 rows high', 'from-the-future, column 7, row 1, 4 columns wide, 4 rows high', 'Todos, column 1, row 5, 4 columns wide, 8 rows high']);
    expect(page.texts()).toEqual(expect.arrayContaining(['from-the-future', 'This version of Axiboard does not have this widget.', 'No pulls here']));
    await page.tap('Open Pull requests');
    expect(page.onSelectTab).not.toHaveBeenCalled();
  });

  it('are moved, sized and taken away without a drag, a step each', async () => {
    await acts('Todos', 'right');
    expect(slotOf('Todos')).toBe('Todos, column 2, row 5, 4 columns wide, 8 rows high');
    await acts('Pull requests', 'narrower');
    await acts('Pull requests', 'taller');
    expect(slotOf('Pull requests')).toContain('5 columns wide, 5 rows high');
    await acts('from-the-future', 'remove');
    expect(slots()).toHaveLength(2);
    await page.tap('Undo');
    expect(slots()).toHaveLength(3);
    await done();
    expect(saved().find(({ id }) => id === 'todos')).toMatchObject({ x: 1, w: 4, h: 8 });
    expect(saved()).toHaveLength(3);
  });

  it('are never smaller than what they need, however often it is asked', async () => {
    const { w, h } = minOf('prs');
    for (let time = 0; time < 12; time++) {
      await acts('Pull requests', 'narrower');
      await acts('Pull requests', 'shorter');
    }
    await done();
    expect(saved().find(({ id }) => id === 'prs')).toMatchObject({ w, h });
  });

  it('are taken away with their button, and said to be none', async () => {
    for (const title of ['Pull requests', 'from-the-future', 'Todos']) await page.tap(`Remove ${title}`);
    expect(slots()).toEqual([]);
    expect(page.has('The Overview is empty. Press Add widgets to choose what it shows.')).toBe(true);
    await done();
    expect(kept.now.layout.items).toEqual([]);
    expect(page.has('This Overview has no widgets')).toBe(true);
  });

  it('opens the size of the one that is tapped, with its moves in the grid', async () => {
    await act(async () => {
      gestureOf(2).tap.onEnd({}, true);
    });
    expect(page.has('8 columns')).toBe(true);
    await page.tap('Move right');
    await page.tap('8 columns');
    await page.tap('Close', 1);
    expect(slotOf('Todos')).toMatch(/^Todos, column 2, row \d+, 8 columns wide, 8 rows high$/);
    await acts('Todos', 'activate');
    expect(page.has('Move left')).toBe(true);
  });

  it('asks the computer only for what the ones in sight show', () => {
    expect(new Set(page.asked())).toEqual(new Set(['pulls', 'plan']));
  });
});

describe('a widget that is dragged', () => {
  const start = (at: number, where = finger()) =>
    act(async () => {
      gestureOf(at).pan.onStart(where);
    });
  const move = (at: number, where: object) =>
    act(async () => {
      gestureOf(at).pan.onUpdate(where);
    });
  const end = (at: number, isDone = true) =>
    act(async () => {
      gestureOf(at).pan.onEnd({}, isDone);
    });

  it('stays under the finger while the others make room, and goes where it is let go', async () => {
    await start(1);
    await move(1, finger(2 * COLUMN));
    // It is not told its new place before it is let go: it follows the finger from the one it had.
    expect(styleOf('from-the-future')).toMatchObject({ left: 6 * COLUMN });
    await end(1);
    expect(slotOf('from-the-future')).toContain('column 9, row 1');
    await page.tap('Undo');
    expect(slotOf('from-the-future')).toContain('column 7, row 1');
  });

  it('by its corner has its new size at once', async () => {
    const corner = { x: 6 * COLUMN - GAP - 5, y: Number(styleOf('Pull requests')?.height) - 5 };
    await start(0, finger(0, 0, corner));
    await move(0, finger(-COLUMN, 0, corner));
    expect(slotOf('Pull requests')).toContain('5 columns wide');
    await end(0);
    await done();
    expect(saved().find(({ id }) => id === 'prs')).toMatchObject({ w: 5, h: 4 });
  });

  it('goes back in its place with Back, which leaves the edit open, and when the gesture is taken away', async () => {
    const alerts = hearAlerts();
    await start(1);
    await move(1, finger(2 * COLUMN));
    await act(async () => {
      back.press();
    });
    expect(slotOf('from-the-future')).toContain('column 7, row 1');
    await start(1);
    await move(1, finger(2 * COLUMN));
    await end(1, false);
    expect(slotOf('from-the-future')).toContain('column 7, row 1');
    expect(page.find('Undo').props.accessibilityState).toMatchObject({ disabled: true });
    expect(alerts.told).toEqual([]);
  });

  it('is let go when the phone is folded, and the edit goes on in the list', async () => {
    await start(1);
    await page.turnsTo(360);
    expect(page.labels().filter((label) => label.startsWith('Remove '))).toHaveLength(3);
    expect(page.find('Undo').props.accessibilityState).toMatchObject({ disabled: true });
  });
});

it('is drawn as it was saved, at once, with what the widgets had read', async () => {
  page.reads({ plan: ready({ plan: { phases: [], done: 0, total: 0, next: null }, todos: [{ id: 'a', line: 1, text: 'Write the guide', done: false }], store: 'db', closers: {}, weeks: [], since: null }) });
  await page.tap('Remove Pull requests');
  await done();
  expect(page.has('Edit overview')).toBe(true);
  expect(page.has('Continue')).toBe(false);
  expect(page.has('Open Todos')).toBe(true);
  expect(page.has('Open Pull requests')).toBe(false);
});
