// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Composing an Overview with the pointer: a widget dragged by itself, by its corner or from the catalogue, the grid that
// scrolls under it, and every way a drag can end.
import { act, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { query } from '../../../../../testing/test-dom';
import { button, cellAt, COLUMN, compose, drag, key, layoutOf, main, page, pass, places, pointer, press, ROW, said, setUp, show, slot, tearDown } from '../../../../../testing/overview-grid-kit';
import { moveWidget } from '../../../../../shared/src/overview/layout';
import type { Placed } from '../../../../../shared/src/overview/types';

const ITEMS: readonly Placed[] = [
  { id: 'needs', x: 0, y: 0, w: 6, h: 4 },
  { id: 'todos', x: 6, y: 0, w: 6, h: 4 },
  { id: 'plan', x: 0, y: 4, w: 4, h: 3 },
];
const START: Readonly<Record<string, string>> = { needs: '0,0 6x4', todos: '6,0 6x4', plan: '0,4 4x3' };

beforeEach(async () => {
  setUp();
  await compose(layoutOf(ITEMS));
});
afterEach(tearDown);

const by = (columns: number, rows: number): { x: number; y: number } => ({ x: columns * COLUMN, y: rows * ROW });
const landing = (): string | null => {
  const style = document.querySelector<HTMLElement>('.ov-e-landing')?.style;
  return style ? `${style.getPropertyValue('--x')},${style.getPropertyValue('--y')} ${style.getPropertyValue('--w')}x${style.getPropertyValue('--h')}` : null;
};
const corner = (id: string): HTMLElement => query(slot(id), '.ov-e-corner');
const pick = (id: string): HTMLElement => query(document, `[data-pick="${id}"]`);
const ghost = (): HTMLElement => query(document, '.ov-e-ghost');
const stage = (): HTMLElement => query(document, '.ov-e-stage');
const board = (): HTMLElement => query(document, '.ov-e-board');

describe('a widget dragged by itself', () => {
  test('follows the pointer, shows where it would land, and goes there when it is let go', () => {
    expect(places()).toEqual(START);
    expect(board().style.height).toBe('268px');
    drag(slot('plan'), by(5, 0));
    expect(slot('plan')).toHaveClass('ov-e-slot is-held', { exact: true });
    expect(slot('plan').style.translate).toBe('500px 0px');
    // It is still where it was, and only its landing says where it goes.
    expect(places()).toEqual(START);
    expect(landing()).toBe('5,4 4x3');
    // There is room to put it under the last one.
    expect(board().style.height).toBe('428px');

    pointer.to({ x: 700 + 751, y: 300 });
    expect(landing()).toBe('8,4 4x3');
    pointer.up();
    expect(places()).toEqual({ ...START, plan: '8,4 4x3' });
    expect(said()).toBe('Plan, column 9, row 5');
    expect(slot('plan').style.translate).toBe('');
    expect(slot('plan')).toHaveClass('ov-e-slot', { exact: true });
    expect(landing()).toBeNull();
  });

  test('goes to the nearest place: from half a column and half a row on', () => {
    drag(slot('plan'), { x: 149, y: 0 });
    expect(landing()).toBe('1,4 4x3');
    pointer.to({ x: 700 + 151, y: 300 });
    expect(landing()).toBe('2,4 4x3');
  });

  test.each([
    ['needs', 6, 0],
    ['needs', 2, 3],
    ['todos', -6, 1],
    ['plan', 2, -4],
    ['plan', -3, 40],
  ])('%s moved by %i, %i makes the others go where the layout says', (id, columns, rows) => {
    const item = ITEMS.find((one) => one.id === id);
    const expected = Object.fromEntries(moveWidget(ITEMS, id, (item?.x ?? 0) + columns, (item?.y ?? 0) + rows).map((one) => [one.id, `${one.x},${one.y} ${one.w}x${one.h}`]));
    drag(slot(id), by(columns, rows));
    // The others are already where they would be.
    const { [id]: held, ...others } = places();
    expect({ ...others, [id]: landing() }).toEqual(expected);
    expect(held).toBe(START[id]);
    pointer.up();
    expect(places()).toEqual(expected);
  });

  test('a press that hardly moves is no drag', () => {
    drag(slot('plan'), { x: 3, y: 3 });
    expect(slot('plan')).not.toHaveClass('is-held');
    pointer.up();
    expect(places()).toEqual(START);
    expect(said()).toBe('');
  });

  test('only the first button of the first pointer holds, one widget at a time', () => {
    pointer.down(slot('plan'), { x: 700, y: 300 }, { button: 2, buttons: 2 });
    pointer.to({ x: 1200, y: 300 }, 2);
    pointer.down(slot('plan'), { x: 700, y: 300 }, { isPrimary: false, pointerId: 2 });
    pointer.to({ x: 1200, y: 300 });
    expect(landing()).toBeNull();

    drag(slot('plan'), by(5, 0));
    pointer.down(slot('needs'), { x: 400, y: 200 });
    pointer.to({ x: 1200, y: 300 });
    pointer.up();
    expect(places()).toEqual({ ...START, plan: '5,4 4x3' });
  });

  test('its button to remove it does not hold it', () => {
    drag(button('Remove Plan'), by(5, 0));
    expect(landing()).toBeNull();
  });

  test('one that has just gone cannot be held', () => {
    act(() => {
      fireEvent.click(button('Remove Plan'));
      drag(slot('plan'), by(5, 0));
    });
    pointer.up();
    expect(places()).toEqual({ needs: '0,0 6x4', todos: '6,0 6x4' });
    expect(said()).toBe('Plan removed');
  });

  test('nothing can be held while it is saved', async () => {
    slot('plan').focus();
    key('ArrowRight');
    main.saveOverviewLayout.mockReturnValue(new Promise(() => undefined));
    await press('Done');
    drag(slot('plan'), by(5, 0));
    expect(landing()).toBeNull();
  });
});

describe('a widget dragged by its corner', () => {
  test('has its new size at once, and keeps its place', () => {
    drag(corner('plan'), by(3, 2));
    expect(slot('plan')).toHaveClass('ov-e-slot is-held is-sized', { exact: true });
    expect(places()).toEqual({ ...START, plan: '0,4 7x5' });
    expect(slot('plan').style.translate).toBe('');
    expect(landing()).toBeNull();
    pointer.up();
    expect(places()).toEqual({ ...START, plan: '0,4 7x5' });
    expect(said()).toBe('Plan, 7 columns wide, 5 rows high');
  });

  test('is never smaller than it can be, nor wider than the columns to its right', () => {
    drag(corner('plan'), by(-4, -4));
    pointer.up();
    expect(places()['plan']).toBe('0,4 3x3');
    drag(corner('todos'), by(3, 0));
    pointer.up();
    expect(places()['todos']).toBe('6,0 6x4');
  });
});

describe('a widget dragged from the catalogue', () => {
  test('is under the pointer, and lands where it is over the grid', () => {
    pointer.down(pick('quicktodo'), { x: 100, y: 300 });
    expect(ghost()).not.toBeVisible();
    pointer.to({ x: 200, y: 320 });
    expect(ghost()).toBeVisible();
    expect(ghost()).toHaveTextContent('Add a todo');
    expect(ghost().style.translate).toBe('200px 320px');
    expect(query(document, '.ov-e-catalogue')).toHaveClass('is-away');
    // Not over the grid yet: it would go nowhere.
    expect(landing()).toBeNull();

    pointer.to(cellAt(6, 5));
    expect(landing()).toBe('5,4 4x3');
    pointer.up();
    expect(places()).toEqual({ ...START, quicktodo: '5,4 4x3' });
    expect(said()).toBe('Add a todo added, column 6, row 5');
    expect(slot('quicktodo')).toHaveClass('is-new');
    expect(ghost()).not.toBeVisible();
    expect(query(document, '.ov-e-catalogue')).not.toHaveClass('is-away');
  });

  test('is not added when it is let go out of the grid, nor by the click that comes with it', async () => {
    pointer.down(pick('quicktodo'), { x: 100, y: 300 });
    pointer.to(cellAt(6, 5));
    pointer.to({ x: 120, y: 340 });
    pointer.up();
    fireEvent.click(pick('quicktodo'));
    expect(places()).toEqual(START);
    await pass();
    await press(pick('quicktodo'));
    expect(places()).toEqual({ ...START, quicktodo: '4,4 4x3' });
  });

  test('one that is in the grid is not dragged from there', () => {
    pointer.down(pick('plan'), { x: 100, y: 300 });
    pointer.to(cellAt(6, 5));
    expect(landing()).toBeNull();
  });
});

describe('near the edge of the grid', () => {
  const frame = (count = 1): void => {
    act(() => {
      for (let i = 0; i < count; i++) vi.advanceTimersToNextFrame();
    });
  };

  test('it scrolls under what is held, which goes along', () => {
    drag(slot('plan'), by(0, 1), { x: 700, y: 520 });
    frame(4);
    expect(stage().scrollTop).toBe(40);
    expect(slot('plan').style.translate).toBe('0px 80px');
    expect(landing()).toBe('0,4 4x3');

    // The other way, until its top.
    pointer.to({ x: 700, y: 120 });
    frame(10);
    expect(stage().scrollTop).toBe(0);
    expect(landing()).toBe('0,0 4x3');

    // Neither in the middle, nor once it is let go.
    pointer.to({ x: 700, y: 300 });
    frame(4);
    expect(stage().scrollTop).toBe(0);
    pointer.to({ x: 700, y: 590 });
    pointer.up();
    frame(4);
    expect(stage().scrollTop).toBe(0);
  });

  test('it does not scroll for a pointer beside it, nor past its end', () => {
    page.scrollable = 25;
    pointer.down(pick('quicktodo'), { x: 100, y: 560 });
    pointer.to({ x: 100, y: 590 });
    frame(3);
    expect(stage().scrollTop).toBe(0);
    pointer.to({ x: 1501, y: 590 });
    frame(3);
    expect(stage().scrollTop).toBe(0);
    pointer.to({ x: 600, y: 590 });
    frame(9);
    expect(stage().scrollTop).toBe(25);
  });
});

describe('a drag that is not let go where the pointer is', () => {
  const ENDS: [string, () => void][] = [
    [
      'Escape',
      () => {
        expect(key('Escape')).toBe(false);
      },
    ],
    [
      'the system takes the pointer',
      () => {
        fireEvent.pointerCancel(window);
      },
    ],
    [
      'the window loses the keyboard',
      () => {
        fireEvent.blur(window);
      },
    ],
    [
      'the widget loses the pointer',
      () => {
        fireEvent.lostPointerCapture(slot('plan'));
      },
    ],
    [
      'the button was let go out of the window',
      () => {
        pointer.to({ x: 1200, y: 300 }, 0);
      },
    ],
  ];
  test.each(ENDS)('changes nothing: %s', (_why, end) => {
    drag(slot('plan'), by(5, 0));
    end();
    expect(places()).toEqual(START);
    expect(landing()).toBeNull();
    expect(slot('plan').style.translate).toBe('');
    expect(said()).toBe('');
    // It is over: the pointer holds nothing any more, and the editor is still there.
    pointer.to({ x: 1300, y: 300 });
    pointer.up();
    expect(places()).toEqual(START);
    expect(button('Done')).toBeVisible();
  });

  test('a corner and one of the catalogue go back too', () => {
    drag(corner('plan'), by(3, 2));
    key('Escape');
    expect(places()).toEqual(START);
    pointer.down(pick('quicktodo'), { x: 100, y: 300 });
    pointer.to(cellAt(6, 5));
    key('Escape');
    expect(places()).toEqual(START);
    expect(ghost()).not.toBeVisible();
    expect(ghost().style.translate).toBe('');
  });

  test('no other key does anything meanwhile', () => {
    slot('needs').focus();
    drag(slot('plan'), by(5, 0));
    for (const name of ['Delete', 'ArrowRight', 'z']) expect(key(name, { metaKey: name === 'z' })).toBe(true);
    pointer.up();
    expect(places()).toEqual({ ...START, plan: '5,4 4x3' });
  });
});

test('a page that is drawn away puts back what was held, and the edit is there when it comes back', async () => {
  tearDown();
  setUp();
  const { project, unmount } = await compose(layoutOf(ITEMS));
  drag(slot('plan'), by(5, 0));
  unmount();
  pointer.up();
  await show(project);
  expect(places()).toEqual(START);
  expect(said()).toBe('');
});
