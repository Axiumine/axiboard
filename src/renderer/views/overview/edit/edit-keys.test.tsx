// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Composing an Overview from the keyboard: what each key does and where it does nothing, what is said of each step, where
// the focus goes when its widget is gone, and the grid that scrolls to the widget of the last step.
import { act, createEvent, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { query } from '../../../../../testing/test-dom';
import { button, compose, key, layoutOf, main, page, places, press, said, scrolledTo, setUp, slot, tearDown } from '../../../../../testing/overview-grid-kit';
import type { Placed } from '../../../../../shared/src/overview/types';

const ITEMS: readonly Placed[] = [
  { id: 'needs', x: 0, y: 0, w: 6, h: 4 },
  { id: 'todos', x: 6, y: 0, w: 6, h: 4 },
  { id: 'plan', x: 0, y: 4, w: 4, h: 3 },
];
const START = { needs: '0,0 6x4', todos: '6,0 6x4', plan: '0,4 4x3' };

beforeEach(setUp);
afterEach(tearDown);

const isEditing = (): boolean => screen.queryByRole('region', { name: 'Edit overview' }) !== null;

describe('on a widget', () => {
  beforeEach(async () => {
    await compose(layoutOf(ITEMS));
  });

  test.each([
    ['plan', 'ArrowRight', false, '1,4 4x3', 'Plan, column 2, row 5'],
    ['plan', 'ArrowUp', false, '0,0 4x3', 'Plan, column 1, row 1'],
    ['needs', 'ArrowDown', false, '0,3 6x4', 'Needs you, column 1, row 4'],
    ['todos', 'ArrowLeft', false, '5,0 6x4', 'Todos, column 6, row 1'],
    ['plan', 'ArrowRight', true, '0,4 5x3', 'Plan, 5 columns wide, 3 rows high'],
    ['needs', 'ArrowLeft', true, '0,0 5x4', 'Needs you, 5 columns wide, 4 rows high'],
    ['plan', 'ArrowDown', true, '0,4 4x4', 'Plan, 4 columns wide, 4 rows high'],
    ['needs', 'ArrowUp', true, '0,0 6x3', 'Needs you, 6 columns wide, 3 rows high'],
  ])('%s: %s, with Shift: %s', (...[id, name, shiftKey, place, words]) => {
    slot(id).focus();
    expect(key(name, { shiftKey })).toBe(false);
    expect(places()[id]).toBe(place);
    expect(said()).toBe(words);
    expect(slot(id)).toHaveFocus();
  });

  test.each([
    ['needs', 'ArrowLeft', false, 'Needs you stays in column 1, row 1'],
    ['needs', 'ArrowUp', false, 'Needs you stays in column 1, row 1'],
    ['plan', 'ArrowUp', true, 'Plan stays 4 columns wide, 3 rows high'],
  ])('%s with nowhere to go says so: %s, with Shift: %s', (...[id, name, shiftKey, words]) => {
    slot(id).focus();
    key(name, { shiftKey });
    expect(places()).toEqual(START);
    expect(said()).toBe(words);
  });

  test('each has its name, and where and how big it is', () => {
    expect(slot('todos')).toHaveAccessibleName('Todos');
    expect(slot('todos')).toHaveAttribute('aria-description', 'column 7, row 1, 6 columns wide, 4 rows high');
    expect(slot('todos')).toHaveAttribute('tabindex', '0');
    // Nothing of what it shows can be reached.
    expect(query(slot('todos'), '.ov-e-still')).toHaveAttribute('inert');
  });

  test('the same words are said again when the same step is done again', () => {
    slot('needs').focus();
    key('ArrowUp');
    const first = query(document, '.ov-w-hidden[aria-live] span');
    key('ArrowUp');
    expect(said()).toBe('Needs you stays in column 1, row 1');
    expect(first).not.toBeInTheDocument();
  });

  test.each(['Delete', 'Backspace'])('%s takes it away, and the focus goes to the one after it', (name) => {
    slot('todos').focus();
    key(name);
    expect(places()).toEqual({ needs: '0,0 6x4', plan: '0,4 4x3' });
    expect(said()).toBe('Todos removed');
    expect(slot('plan')).toHaveFocus();
    // The last one: the one before it.
    key(name);
    expect(slot('needs')).toHaveFocus();
    key(name);
    expect(places()).toEqual({});
    expect(screen.getByText('The Overview is empty. Drag a widget here, or press it in the catalogue.')).toBeVisible();
    expect(screen.getByRole('searchbox')).toHaveFocus();
  });

  test('the keys on its button to remove it are its own too', () => {
    button('Remove Todos').focus();
    key('ArrowDown', { shiftKey: true });
    expect(places()['todos']).toBe('6,0 6x5');
    // Enter and space are the button's.
    expect(key('Enter')).toBe(true);
    expect(places()['todos']).toBe('6,0 6x5');
  });
});

describe('undo and redo', () => {
  beforeEach(async () => {
    await compose(layoutOf(ITEMS));
  });

  test('go back and again from anywhere in the editor, and say what they undo', () => {
    slot('plan').focus();
    key('ArrowRight');
    key('ArrowRight');
    expect(places()['plan']).toBe('2,4 4x3');
    expect(key('z', { metaKey: true })).toBe(false);
    expect(places()['plan']).toBe('1,4 4x3');
    expect(said()).toBe('Undone: Plan, column 3, row 5');
    expect(key('Z', { metaKey: true, shiftKey: true })).toBe(false);
    expect(places()['plan']).toBe('2,4 4x3');
    expect(said()).toBe('Plan, column 3, row 5');

    button('Done').focus();
    key('z', { ctrlKey: true });
    key('z', { ctrlKey: true });
    expect(places()).toEqual(START);
    // Ctrl+Y is redo; Cmd+Y is nothing of the editor.
    expect(key('y', { metaKey: true })).toBe(true);
    expect(places()).toEqual(START);
    expect(key('y', { ctrlKey: true })).toBe(false);
    expect(places()['plan']).toBe('1,4 4x3');
    expect(key('c', { metaKey: true })).toBe(true);
  });

  test('their buttons do the same, and keep the focus when there is nothing left', async () => {
    expect(button('Undo')).toHaveAttribute('aria-disabled', 'true');
    slot('plan').focus();
    key('Delete');
    expect(button('Undo')).not.toHaveAttribute('aria-disabled');
    button('Undo').focus();
    await press('Undo');
    expect(places()).toEqual(START);
    expect(said()).toBe('Undone: Plan removed');
    expect(button('Undo')).toHaveAttribute('aria-disabled', 'true');
    expect(button('Undo')).toHaveFocus();
    await press('Undo');
    expect(places()).toEqual(START);
    await press('Redo');
    expect(places()).toEqual({ needs: '0,0 6x4', todos: '6,0 6x4' });
    expect(button('Redo')).toHaveAttribute('aria-disabled', 'true');
  });

  test('the focus of a widget that is undone goes to another one, and stays where it is elsewhere', async () => {
    await press('Add Add a todo');
    slot('quicktodo').focus();
    key('z', { metaKey: true });
    expect(slot('plan')).toHaveFocus();
    // A step that takes nothing away leaves it there.
    key('ArrowRight', { shiftKey: true });
    expect(slot('plan')).toHaveFocus();

    slot('plan').focus();
    button('Another view').focus();
    await press('Empty');
    expect(button('Another view')).toHaveFocus();
  });

  test('on another system their buttons have its keys', async () => {
    tearDown();
    setUp();
    Object.assign(window.api, { platform: 'linux' });
    await compose(layoutOf(ITEMS));
    expect(button('Undo')).toHaveAttribute('title', 'Undo (Ctrl+Z)');
    expect(button('Redo')).toHaveAttribute('title', 'Redo (Ctrl+Shift+Z)');
  });
});

describe('the keys that are not of the editor', () => {
  /** Whether the page left the key to somebody else, with the Overview as it was. */
  function isLeft(name: string, held: KeyboardEventInit = {}): boolean {
    const isFree = key(name, held);
    expect(places()).toEqual(START);
    expect(isEditing()).toBe(true);
    return isFree;
  }

  beforeEach(async () => {
    await compose(layoutOf(ITEMS));
    slot('plan').focus();
  });

  test('those with Alt, and those nothing is for', () => {
    expect(isLeft('ArrowRight', { altKey: true })).toBe(true);
    expect(isLeft('a')).toBe(true);
    button('Done').focus();
    expect(isLeft('ArrowRight')).toBe(true);
    expect(isLeft('Delete')).toBe(true);
  });

  test('those of a field: it has its own undo and its own arrows', () => {
    const search = screen.getByRole('searchbox');
    search.focus();
    expect(isLeft('ArrowLeft')).toBe(true);
    expect(isLeft('Backspace')).toBe(true);
    expect(isLeft('z', { metaKey: true })).toBe(true);
  });

  test('those of a word that is being written, and those somebody took', () => {
    expect(isLeft('ArrowRight', { isComposing: true })).toBe(true);
    const event = createEvent.keyDown(slot('plan'), { key: 'ArrowRight' });
    event.preventDefault();
    fireEvent(slot('plan'), event);
    expect(places()).toEqual(START);
  });

  test('those for a dialog, for another part of the page, and all of them while something is over the Overview', () => {
    const dialog = document.createElement('div');
    dialog.className = 'quick-open-overlay';
    document.body.append(dialog);
    expect(isLeft('Escape')).toBe(true);
    dialog.remove();
    page.isCovered = true;
    expect(isLeft('Escape')).toBe(true);
    page.isCovered = false;
    button('Another view').focus();
    expect(isLeft('Escape')).toBe(true);
    expect(isLeft('z', { metaKey: true })).toBe(true);
    act(() => {
      fireEvent.keyDown(document, { key: 'Escape' });
    });
    expect(isEditing()).toBe(true);
  });

  test('with the focus nowhere they are the editor’s', async () => {
    slot('plan').blur();
    expect(key('Escape')).toBe(false);
    await act(() => Promise.resolve());
    expect(isEditing()).toBe(false);
    expect(main.confirmUnsavedChanges).not.toHaveBeenCalled();
  });
});

describe('the widget of the last step', () => {
  const FAR: readonly Placed[] = [...ITEMS, { id: 'schedules', x: 0, y: 7, w: 4, h: 20 }];
  const stage = (): HTMLElement => query(document, '.ov-e-stage');

  test('comes in sight, where it goes and not where it is on its way', async () => {
    await compose(layoutOf(FAR));
    slot('plan').focus();
    key('ArrowRight');
    // In sight already: the grid stays where it is.
    expect(scrolledTo).toEqual([]);

    await press('Add Add a todo');
    expect(places()['quicktodo']).toBe('5,4 4x3');
    expect(scrolledTo).toEqual([]);
    await press('Remove Add a todo');

    // Taller than the view: its top.
    slot('schedules').focus();
    key('ArrowDown', { shiftKey: true });
    expect(scrolledTo).toEqual([{ top: 60 + 7 * 40 - 12, behavior: 'smooth' }]);
    expect(stage().scrollTop).toBe(328);

    // Over the view: its top again.
    slot('needs').focus();
    key('ArrowRight', { shiftKey: true });
    expect(scrolledTo.at(-1)).toEqual({ top: 60 - 12, behavior: 'smooth' });
  });

  test('under the view, it comes to its bottom; at once for who wants no motion', async () => {
    page.isReduced = true;
    await compose(layoutOf([...FAR.slice(0, 3), { id: 'schedules', x: 0, y: 7, w: 4, h: 5 }, { id: 'quota', x: 0, y: 12, w: 4, h: 4 }]));
    slot('quota').focus();
    key('ArrowRight', { shiftKey: true });
    // Its bottom is at 60 + 16 rows, and the view is 500 high.
    expect(scrolledTo).toEqual([{ top: 60 + 16 * 40 - 12 - 500 + 12, behavior: 'auto' }]);
  });

  test('a step of many widgets, or one that took its widget away, scrolls nothing', async () => {
    await compose(layoutOf(FAR));
    stage().scrollTop = 200;
    await press('Suggested');
    await press('Remove Tasks');
    expect(scrolledTo).toEqual([]);
  });
});
